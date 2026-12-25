import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { authConfig } from "../config.js";
import type { Prisma, User as UserRecord } from "../generated/prisma/client.js";
import { IdentityProvider, UserType } from "../generated/prisma/enums.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { GoogleVerifier } from "./google-verifier.js";
import { OtpSender } from "./otp-sender.js";

export const otpLength = 6;
const otpTtlSeconds = 10 * 60;
const maxAttempts = 5;
const resendCooldownSeconds = 30;
const maxCodesPerPhonePerHour = 5;
const maxCodesPerIpPerHour = 20;
export const sessionTtlSeconds = 30 * 24 * 60 * 60;
/**
 * An anonymous account exists only as this session, so it lasts a year: when it ends, nobody
 * can reach the account again.
 */
export const anonymousSessionTtlSeconds = 365 * 24 * 60 * 60;

type Tx = Prisma.TransactionClient;
type SessionMeta = { ip: string | null; userAgent: string | null };

/**
 * ANONYMOUS_USER_LIMIT_PER_HOUR: anonymous accounts one network address may start in an hour.
 * High by default, because mobile networks put many people behind one address.
 */
export function anonymousLimitPerHour() {
  const value = Number(process.env.ANONYMOUS_USER_LIMIT_PER_HOUR ?? "200");
  if (!Number.isInteger(value) || value < 1) {
    throw new Error("ANONYMOUS_USER_LIMIT_PER_HOUR must be a whole number above 0.");
  }
  return value;
}
/** How stale `last_seen_at` may get before a request updates it, to avoid a write per request. */
const lastSeenPrecisionMs = 5 * 60 * 1000;

/** What the API returns about a user. */
export interface User {
  id: string;
  type: UserType;
  /** Null for an anonymous user, and for one who signed up with Google. */
  phone: string | null;
  name: string | null;
  createdAt: Date;
}

function toUser({ id, type, phone, name, createdAt }: UserRecord): User {
  return { id, type, phone, name, createdAt };
}

function openSession(tx: Tx, userId: string, token: string, meta: SessionMeta, ttlSeconds: number) {
  return tx.session.create({
    data: {
      userId,
      tokenHash: sha256(token),
      userAgent: meta.userAgent?.slice(0, 300) ?? null,
      ip: meta.ip,
      expiresAt: secondsFromNow(ttlSeconds),
    },
  });
}

/**
 * Moves everything an anonymous user made into the account they just signed in to, then
 * removes the anonymous user. Where both have a draft for one design, the newer one is kept.
 */
async function mergeUsers(tx: Tx, fromId: string, toId: string) {
  await tx.$executeRaw`
    UPDATE event_members SET user_id = ${toId}::uuid
    WHERE user_id = ${fromId}::uuid
      AND event_id NOT IN (SELECT event_id FROM event_members WHERE user_id = ${toId}::uuid)`;
  await tx.$executeRaw`
    DELETE FROM drafts kept USING drafts moved
    WHERE kept.user_id = ${toId}::uuid AND moved.user_id = ${fromId}::uuid
      AND moved.template_id = kept.template_id AND moved.updated_at > kept.updated_at`;
  await tx.$executeRaw`
    UPDATE drafts SET user_id = ${toId}::uuid
    WHERE user_id = ${fromId}::uuid
      AND template_id NOT IN (SELECT template_id FROM drafts WHERE user_id = ${toId}::uuid)`;
  await tx.$executeRaw`
    INSERT INTO template_views (user_id, template_id, viewed_at)
    SELECT ${toId}::uuid, template_id, viewed_at FROM template_views WHERE user_id = ${fromId}::uuid
    ON CONFLICT (user_id, template_id)
    DO UPDATE SET viewed_at = GREATEST(template_views.viewed_at, EXCLUDED.viewed_at)`;
  await tx.$executeRaw`
    INSERT INTO user_template_shortlist (user_id, template_id, created_at)
    SELECT ${toId}::uuid, template_id, created_at FROM user_template_shortlist
    WHERE user_id = ${fromId}::uuid
    ON CONFLICT (user_id, template_id) DO NOTHING`;
  await tx.$executeRaw`
    INSERT INTO user_template_likes (user_id, template_id, created_at)
    SELECT ${toId}::uuid, template_id, created_at FROM user_template_likes
    WHERE user_id = ${fromId}::uuid
    ON CONFLICT (user_id, template_id) DO NOTHING`;
  // Takes the anonymous user's sessions and anything not moved with it.
  await tx.user.delete({ where: { id: fromId } });
}

/**
 * Opens a session for someone who proved who they are. `existing` is their account, or null the
 * first time. An anonymous visitor's account becomes the new one or is merged into `existing`.
 */
async function enterAccount(
  tx: Tx,
  { existing, visitorId, details, name, meta }: {
    existing: UserRecord | null;
    visitorId: string | null;
    details: Pick<Prisma.UserUncheckedCreateInput, "phone" | "phoneVerifiedAt">;
    name: string | null;
    meta: SessionMeta;
  },
) {
  const visitor = visitorId
    ? await tx.user.findFirst({ where: { id: visitorId, type: UserType.ANONYMOUS } })
    : null;
  const registered = { ...details, type: UserType.REGISTERED };
  let user: UserRecord;
  if (existing) {
    user = existing;
    if (visitor) await mergeUsers(tx, visitor.id, existing.id);
  } else if (visitor) {
    // The year-long anonymous session ends; the session below replaces it.
    await tx.session.updateMany({
      where: { userId: visitor.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    user = await tx.user.update({
      where: { id: visitor.id },
      data: { ...registered, name: name ?? visitor.name, createdIp: visitor.createdIp ?? meta.ip },
    });
  } else {
    user = await tx.user.create({ data: { ...registered, name, createdIp: meta.ip } });
  }

  const token = randomBytes(32).toString("base64url");
  await openSession(tx, user.id, token, meta, sessionTtlSeconds);
  return { token, user: toUser(user), isNewUser: !existing };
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
  private readonly anonymousLimit = anonymousLimitPerHour();

  constructor(
    private readonly prisma: PrismaService,
    private readonly sender: OtpSender,
    private readonly google: GoogleVerifier,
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
   * Starts an account for a visitor who has not signed in: a user with no phone and a session,
   * so what they make (drafts, invitations) has an owner and shows in their dashboard.
   */
  async startAnonymous(meta: SessionMeta) {
    const now = new Date();
    if (meta.ip) {
      const hourAgo = new Date(now.getTime() - 60 * 60 * 1000);
      const recent = await this.prisma.user.count({
        where: { type: UserType.ANONYMOUS, createdIp: meta.ip, createdAt: { gt: hourAgo } },
      });
      if (recent >= this.anonymousLimit) {
        throw tooManyRequests("Too many new visitors from this network. Try again in an hour.", 3600);
      }
    }
    // Anonymous users whose every session has ended can never be reached again. Those who
    // published nothing are removed, with their drafts.
    await this.prisma.user.deleteMany({
      where: {
        type: UserType.ANONYMOUS,
        memberships: { none: {} },
        sessions: { none: { revokedAt: null, expiresAt: { gt: now } } },
      },
    });

    const token = randomBytes(32).toString("base64url");
    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({ data: { type: UserType.ANONYMOUS, createdIp: meta.ip } });
      await openSession(tx, created.id, token, meta, anonymousSessionTtlSeconds);
      return created;
    });
    return { token, user: toUser(user) };
  }

  /**
   * Checks the code. On success, creates the account if this phone is new (sign up), opens
   * a session and returns its token, which goes only into the cookie.
   *
   * `visitorId` is the user the request was already signed in as. When that user is anonymous,
   * it becomes the registered account (new phone) or is merged into it (known phone), so
   * nothing the visitor made is lost.
   */
  async verifyCode(
    phone: string,
    code: string,
    name: string | null,
    meta: SessionMeta,
    visitorId: string | null = null,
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

    return this.prisma.$transaction(async (tx) => {
      // Only one request can use the code, even if two arrive together.
      const used = await tx.otpChallenge.updateMany({
        where: { id: challenge.id, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      if (used.count !== 1) {
        throw new BadRequestException("This code was already used. Ask for a new one.");
      }

      return enterAccount(tx, {
        existing: await tx.user.findUnique({ where: { phone } }),
        visitorId,
        details: { phone, phoneVerifiedAt: new Date() },
        name,
        meta,
      });
    });
  }

  /**
   * Signs in with a Google ID token, creating the account the first time. `visitorId` works as
   * in `verifyCode`: what an anonymous visitor made comes along.
   */
  async signInWithGoogle(credential: string, meta: SessionMeta, visitorId: string | null = null) {
    const { subject, email, name } = await this.google.verify(credential);
    const key = { provider: IdentityProvider.GOOGLE, subject };

    return this.prisma.$transaction(async (tx) => {
      // One first sign-in per Google account at a time, so a double click makes one user.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"google:" + subject}))`;
      const identity = await tx.userIdentity.findUnique({
        where: { provider_subject: key },
        include: { user: true },
      });
      const result = await enterAccount(tx, {
        existing: identity?.user ?? null,
        visitorId,
        details: {},
        name,
        meta,
      });
      if (!identity) {
        await tx.userIdentity.create({ data: { ...key, email, userId: result.user.id } });
      } else if (email && email !== identity.email) {
        await tx.userIdentity.update({ where: { id: identity.id }, data: { email } });
      }
      return result;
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
