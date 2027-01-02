import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client.js";
import { EventStatus, LinkKind } from "../generated/prisma/enums.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { invitationNotFound } from "./event-access.js";
import { GuestsService } from "./guests.service.js";
import { browserKeyHash, parseRsvp } from "./rsvp-input.js";
import type { RsvpDashboardDto, RsvpHouseholdDto, RsvpReplyDto } from "./rsvps.dto.js";
import { isLinkToken } from "./tokens.js";
import { linkFunctionIds, selectedFunctionIds } from "./visibility.js";

const replyFields = {
  name: true,
  wish: true,
  updatedAt: true,
  answers: { select: { functionId: true, adults: true, children: true } },
} satisfies Prisma.RsvpSelect;
type Reply = Prisma.RsvpGetPayload<{ select: typeof replyFields }>;

/** A change to the invitation can hide previously answered functions or add unanswered ones. */
function visibleReply(reply: Reply | null | undefined, visible: string[]): RsvpReplyDto | null {
  if (!reply) return null;
  const answers = visible.flatMap((id) => reply.answers.filter(({ functionId }) => functionId === id));
  if (!answers.length) return null;
  return { name: reply.name, wish: reply.wish, answers, updatedAt: reply.updatedAt.toISOString() };
}

async function audience(tx: Prisma.TransactionClient, token: string, key?: string) {
  const group = { select: { eventId: true, functions: { select: { functionId: true } } } };
  const link = await tx.inviteLink.findUnique({
    where: { token },
    select: {
      id: true, eventId: true, kind: true, functionIds: true, revokedAt: true, expiresAt: true,
      event: {
        select: {
          status: true,
          functions: { orderBy: { position: "asc" }, select: { id: true, audience: true } },
        },
      },
      guest: {
        select: {
          id: true, eventId: true, maxAdults: true, maxChildren: true,
          groups: { select: { group } },
          overrides: { select: { functionId: true, access: true } },
        },
      },
      group,
    },
  });
  if (
    !link || link.revokedAt || (link.expiresAt && link.expiresAt <= new Date()) ||
    link.event.status !== EventStatus.PUBLISHED ||
    (link.kind === LinkKind.PERSONAL ? link.guest?.eventId !== link.eventId : !!link.guest) ||
    (link.kind === LinkKind.GROUP ? link.group?.eventId !== link.eventId : !!link.group)
  ) invitationNotFound();

  const browserHash = link.guest ? null : browserKeyHash(key);
  const where: Prisma.RsvpWhereUniqueInput | null = link.guest
    ? { guestId: link.guest.id }
    : browserHash ? { linkId_browserHash: { linkId: link.id, browserHash } } : null;
  return { link, where, browserHash, visible: linkFunctionIds(link) };
}

// A shared link can generate arbitrarily many identities. Throttle new ones only, so existing
// households can still correct their replies. No IP addresses or raw browser keys are retained.
const sharedRepliesPerHour = 500;

@Injectable()
export class RsvpsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly guests: GuestsService,
  ) {}

  async get(token: string, key?: string) {
    if (!isLinkToken(token)) invitationNotFound();
    return this.prisma.$transaction(async (tx) => {
      const { where, visible } = await audience(tx, token, key);
      if (!where) return null;
      const reply = await tx.rsvp.findUnique({ where, select: replyFields });
      return visibleReply(reply, visible);
    }, { isolationLevel: "RepeatableRead" });
  }

  async save(token: string, key: string | undefined, body: unknown) {
    if (!isLinkToken(token)) invitationNotFound();
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Serialize submissions and link revocation before checking identity and replacing answers.
        await tx.$queryRaw`SELECT id FROM invite_links WHERE token = ${token} FOR UPDATE`;
        const { link, where, browserHash, visible } = await audience(tx, token, key);
        if (!where) throw new BadRequestException("X-RSVP-Key is required on shared links.");
        const { name, wish, answers } = parseRsvp(body, visible, link.guest);
        const existing = await tx.rsvp.findUnique({ where, select: { id: true } });
        if (browserHash && !existing) {
          const count = await tx.rsvp.count({
            where: { linkId: link.id, createdAt: { gt: new Date(Date.now() - 3_600_000) } },
          });
          if (count >= sharedRepliesPerHour) {
            throw new HttpException("Too many new replies. Try again later.", HttpStatus.TOO_MANY_REQUESTS);
          }
        }
        const fields = { name, wish, linkId: link.id };
        const createMany = { data: answers };
        const reply = existing
          ? await tx.rsvp.update({
              where: { id: existing.id },
              data: { ...fields, answers: { deleteMany: {}, createMany } },
              select: replyFields,
            })
          : await tx.rsvp.create({
              data: { ...fields, guestId: link.guest?.id, browserHash, answers: { createMany } },
              select: replyFields,
            });
        return visibleReply(reply, visible);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2003", "P2034"].includes(error.code)) {
        throw new ConflictException("The invitation changed while you replied. Refresh and try again.");
      }
      throw error;
    }
  }

  async dashboard(eventId: string): Promise<RsvpDashboardDto> {
    return this.prisma.$transaction(async (tx) => {
      const roster = await this.guests.overview(eventId, tx);
      const replies = await tx.rsvp.findMany({
        where: { link: { eventId } },
        select: { ...replyFields, id: true, guestId: true, link: { select: { kind: true, groupId: true, functionIds: true } } },
        orderBy: { createdAt: "asc" },
      });
      const personal = new Map(replies.filter((row) => row.guestId).map((row) => [row.guestId, row]));
      const households: RsvpHouseholdDto[] = [];
      for (const { id, name, phone, linkToken, seesFunctionIds } of roster.guests) {
        if (seesFunctionIds.length) households.push({
          id, kind: LinkKind.PERSONAL, name, phone, linkToken, seesFunctionIds,
          reply: visibleReply(personal.get(id), seesFunctionIds),
        });
      }

      // A shared link has no roster of pending guests. Each actual reply represents one household.
      const groups = new Map(roster.groups.map((group) => [group.id, group.seesFunctionIds]));
      for (const row of replies) {
        if (row.guestId || row.link.kind === LinkKind.PERSONAL) continue;
        const seesFunctionIds = row.link.kind === LinkKind.SELECTION
          ? selectedFunctionIds(roster.functions, row.link.functionIds)
          : row.link.kind === LinkKind.OPEN
            ? roster.openLink.seesFunctionIds
            : groups.get(row.link.groupId ?? "") ?? [];
        const reply = visibleReply(row, seesFunctionIds);
        if (reply) households.push({
          id: row.id, kind: row.link.kind, name: reply.name, phone: null, linkToken: null, seesFunctionIds, reply,
        });
      }
      return { functions: roster.functions, households };
    }, { isolationLevel: "RepeatableRead" });
  }
}
