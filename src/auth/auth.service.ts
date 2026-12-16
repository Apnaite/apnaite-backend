import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { authConfig } from "../config.js";
import type { User as UserRecord } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { OtpSender } from "./otp-sender.js";

export const otpLength = 6;
const otpTtlSeconds = 10 * 60;
const maxAttempts = 5;
const resendCooldownSeconds = 30;
const maxCodesPerPhonePerHour = 5;
const maxCodesPerIpPerHour = 20;
export const sessionTtlSeconds = 30 * 24 * 60 * 60;
/** How stale `last_seen_at` may get before a request updates it, to avoid a write per request. */
const lastSeenPrecisionMs = 5 * 60 * 1000;

/** What the API returns about a user. */
export interface User {
  id: string;
  phone: string;
  name: string | null;
  createdAt: Date;
}

function toUser({ id, phone, name, createdAt }: UserRecord): User {
  return { id, phone, name, createdAt };
}

function sha256(value: string) {
  return createHash("sha256").update(value).digest();
}

function secondsFromNow(seconds: number) {
  return new Date(Date.now() + seconds * 1000);
}

function tooManyRequests(message: string, retryAfterSeconds: number) {
  return new HttpException(
    { statusCode: 429, message, retryAfterSeconds },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

@Injectable()
export class AuthService {
  /** Fixed development code (DEV_OTP_CODE, 111111 by default), or null for random codes. */
  private readonly devOtpCode = authConfig().devOtpCode;
  private readonly signInEnabled = authConfig().delivery !== "disabled";

  constructor(
    private readonly prisma: PrismaService,
    private readonly sender: OtpSender,
  ) {}

  /** Sends a new login code to `phone`. The same call serves sign up and log in. */
  async requestCode(phone: string, ip: string | null) {
    if (!this.signInEnabled) {
      throw new ServiceUnavailableException("Sign-in isn't available yet. Invitations work without it.");
    }
    const code =
      this.devOtpCode ??
      randomInt(0, 10 ** otpLength)
        .toString()
        .padStart(otpLength, "0");
    const hourAgo = new Date(Date.now() - 60 * 60 * 1000);

    await this.prisma.$transaction(async (tx) => {
      // One request per phone at a time, so the limits below can't be raced.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${phone}))`;

      const recent = await tx.otpChallenge.aggregate({
        where: { phone, createdAt: { gt: hourAgo } },
        _max: { createdAt: true },
        _count: true,
      });
      const last = recent._max.createdAt;
      if (last) {
        const wait = Math.ceil(resendCooldownSeconds - (Date.now() - last.getTime()) / 1000);
        if (wait > 0) {
          throw tooManyRequests(`Wait ${wait} seconds before asking for another code.`, wait);
        }
      }
      // Hourly limits protect SMS costs; the development login sends nothing, so it skips them.
      if (!this.devOtpCode && recent._count >= maxCodesPerPhonePerHour) {
        throw tooManyRequests("Too many codes for this number. Try again in an hour.", 3600);
      }
      if (ip && !this.devOtpCode) {
        const fromIp = await tx.otpChallenge.count({ where: { ip, createdAt: { gt: hourAgo } } });
        if (fromIp >= maxCodesPerIpPerHour) {
          throw tooManyRequests("Too many codes requested. Try again in an hour.", 3600);
        }
      }

      // A new code replaces any earlier one that is still open.
      await tx.otpChallenge.updateMany({
        where: { phone, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      const id = crypto.randomUUID();
      await tx.otpChallenge.create({
        data: {
          id,
          phone,
          codeHash: sha256(`${id}:${code}`),
          expiresAt: secondsFromNow(otpTtlSeconds),
          ip,
        },
      });
      // Inside the transaction: if sending fails, the code is not recorded.
      await this.sender.send(phone, code);
    });

    return { expiresInSeconds: otpTtlSeconds, resendAfterSeconds: resendCooldownSeconds };
  }

  /**
   * Checks the code. On success, creates the account if this phone is new (sign up), opens
   * a session and returns its token, which goes only into the cookie.
   */
  async verifyCode(
    phone: string,
    code: string,
    name: string | null,
    meta: { ip: string | null; userAgent: string | null },
  ) {
    const challenge = await this.prisma.otpChallenge.findFirst({
      where: { phone, consumedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
      select: { id: true, codeHash: true },
    });
    // Counts the try before checking it; fails once the limit is reached.
    const counted = challenge
      ? await this.prisma.otpChallenge.updateMany({
          where: { id: challenge.id, attempts: { lt: maxAttempts } },
          data: { attempts: { increment: 1 } },
        })
      : null;
    if (!challenge || counted?.count !== 1) {
      throw new BadRequestException(
        "This code has expired or was tried too many times. Ask for a new one.",
      );
    }
    if (!timingSafeEqual(challenge.codeHash, sha256(`${challenge.id}:${code}`))) {
      throw new BadRequestException("That code isn’t right. Check the latest message and try again.");
    }

    const token = randomBytes(32).toString("base64url");
    return this.prisma.$transaction(async (tx) => {
      // Only one request can use the code, even if two arrive together.
      const used = await tx.otpChallenge.updateMany({
        where: { id: challenge.id, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      if (used.count !== 1) {
        throw new BadRequestException("This code was already used. Ask for a new one.");
      }

      const existing = await tx.user.findUnique({ where: { phone } });
      const user =
        existing ?? (await tx.user.create({ data: { phone, name, phoneVerifiedAt: new Date() } }));

      await tx.session.create({
        data: {
          userId: user.id,
          tokenHash: sha256(token),
          userAgent: meta.userAgent?.slice(0, 300) ?? null,
          ip: meta.ip,
          expiresAt: secondsFromNow(sessionTtlSeconds),
        },
      });
      return { token, user: toUser(user), isNewUser: !existing };
    });
  }

  /** The signed-in user for a session token, or null. */
  async authenticate(token: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: sha256(token) },
      include: { user: true },
    });
    const now = Date.now();
    if (!session || session.revokedAt || session.expiresAt.getTime() <= now) return null;

    if (now - session.lastSeenAt.getTime() > lastSeenPrecisionMs) {
      await this.prisma.session.update({
        where: { id: session.id },
        data: { lastSeenAt: new Date(now) },
      });
    }
    return { user: toUser(session.user), sessionId: session.id };
  }

  async updateProfile(userId: string, name: string) {
    return toUser(await this.prisma.user.update({ where: { id: userId }, data: { name } }));
  }

  async logout(sessionId: string) {
    await this.prisma.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async logoutEverywhere(userId: string) {
    await this.prisma.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
