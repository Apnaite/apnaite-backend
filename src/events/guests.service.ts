import { BadRequestException, ConflictException, Injectable } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client.js";
import { Channel, LinkKind, type FunctionAudience } from "../generated/prisma/enums.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { invitationNotFound } from "./event-access.js";
import { ensureFunctionLinks, removeFromSelections } from "./function-links.js";
import { guestLimits, type GroupInput, type GuestInput } from "./guest-input.js";
import { newLinkToken } from "./tokens.js";
import { visibleFunctionIds } from "./visibility.js";

type Tx = Prisma.TransactionClient;

function uniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/**
 * Tokens have 60 random bits, so a repeat is not retried: inside a transaction Postgres would
 * abort anyway, and the request can simply be sent again.
 */
function createLink(tx: Tx, data: Omit<Prisma.InviteLinkUncheckedCreateInput, "token">) {
  return tx.inviteLink.create({ data: { ...data, token: newLinkToken() } });
}

@Injectable()
export class GuestsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Everything the host's guest page shows, in one read. */
  async overview(eventId: string, db: Tx = this.prisma) {
    const activeLink = {
      where: { revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
      orderBy: { createdAt: "desc" },
      take: 1,
    } satisfies Prisma.InviteLinkFindManyArgs;
    const event = await db.event.findUniqueOrThrow({
      where: { id: eventId },
      select: {
        functions: {
          orderBy: { position: "asc" },
          select: { id: true, name: true, kind: true, date: true, startTime: true, audience: true },
        },
        groups: {
          orderBy: { position: "asc" },
          include: {
            functions: { select: { functionId: true } },
            links: activeLink,
            _count: { select: { members: true } },
          },
        },
        guests: {
          orderBy: { createdAt: "asc" },
          include: {
            groups: { select: { groupId: true } },
            overrides: { select: { functionId: true, access: true } },
            links: activeLink,
            deliveries: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
          },
        },
        links: { where: { kind: LinkKind.OPEN, revokedAt: null }, orderBy: { createdAt: "asc" }, take: 1 },
      },
    });

    const { functions } = event;
    const groupFunctions = new Map(
      event.groups.map((group) => [group.id, group.functions.map(({ functionId }) => functionId)]),
    );
    const linkState = (link?: { token: string; firstOpenedAt: Date | null; lastOpenedAt: Date | null; openCount: number }) => ({
      linkToken: link?.token ?? null,
      firstOpenedAt: link?.firstOpenedAt ?? null,
      lastOpenedAt: link?.lastOpenedAt ?? null,
      openCount: link?.openCount ?? 0,
    });

    return {
      functions: functions.map(({ date, ...item }) => ({ ...item, date: date?.toISOString().slice(0, 10) ?? null })),
      openLink: {
        linkToken: event.links[0]?.token ?? null,
        seesFunctionIds: visibleFunctionIds(functions),
      },
      groups: event.groups.map((group) => ({
        id: group.id,
        name: group.name,
        side: group.side,
        functionIds: groupFunctions.get(group.id) ?? [],
        guestCount: group._count.members,
        seesFunctionIds: visibleFunctionIds(functions, { groupFunctionIds: groupFunctions.get(group.id) }),
        ...linkState(group.links[0]),
      })),
      guests: event.guests.map((guest) => {
        const groupIds = guest.groups.map(({ groupId }) => groupId);
        return {
          id: guest.id,
          name: guest.name,
          salutation: guest.salutation,
          phone: guest.phone,
          side: guest.side,
          maxAdults: guest.maxAdults,
          maxChildren: guest.maxChildren,
          notes: guest.notes,
          groupIds,
          overrides: guest.overrides,
          seesFunctionIds: visibleFunctionIds(functions, {
            groupFunctionIds: groupIds.flatMap((id) => groupFunctions.get(id) ?? []),
            overrides: guest.overrides,
          }),
          lastSentAt: guest.deliveries[0]?.createdAt ?? null,
          ...linkState(guest.links[0]),
        };
      }),
    };
  }

  /** Throws 400 unless every id is one of the event's functions or groups. */
  private async assertOwn(tx: Tx, eventId: string, ids: { functionIds?: string[]; groupIds?: string[] }) {
    const { functionIds = [], groupIds = [] } = ids;
    if (functionIds.length) {
      const found = await tx.eventFunction.count({ where: { eventId, id: { in: functionIds } } });
      if (found !== functionIds.length) throw new BadRequestException("functionIds: Use this invitation's functions.");
    }
    if (groupIds.length) {
      const found = await tx.guestGroup.count({ where: { eventId, id: { in: groupIds } } });
      if (found !== groupIds.length) throw new BadRequestException("groupIds: Use this invitation's groups.");
    }
  }

  async setAudience(eventId: string, functionId: string, audience: FunctionAudience) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM events WHERE id = ${eventId}::uuid FOR UPDATE`;
      const item = await tx.eventFunction.findFirst({ where: { id: functionId, eventId } });
      if (!item) invitationNotFound();
      if (item.audience === audience) return;
      await tx.eventFunction.update({ where: { id: functionId }, data: { audience } });
      if (audience === "RESTRICTED") {
        await removeFromSelections(tx, eventId, [functionId]);
      }
    });
  }

  functionLinks(eventId: string) {
    return this.prisma.$transaction((tx) => ensureFunctionLinks(tx, eventId));
  }

  // ------------------------------------------------------------------ groups

  async createGroup(eventId: string, input: GroupInput) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const total = await tx.guestGroup.count({ where: { eventId } });
        if (total >= guestLimits.groupsPerEvent) {
          throw new BadRequestException(`An invitation can have at most ${guestLimits.groupsPerEvent} groups.`);
        }
        await this.assertOwn(tx, eventId, { functionIds: input.functionIds });
        const group = await tx.guestGroup.create({
          data: {
            eventId,
            name: input.name!,
            side: input.side,
            position: total,
            functions: { create: (input.functionIds ?? []).map((functionId) => ({ functionId })) },
          },
        });
        await createLink(tx, { eventId, kind: LinkKind.GROUP, groupId: group.id });
        return { id: group.id };
      });
    } catch (error) {
      if (uniqueViolation(error)) throw new ConflictException(`There is already a group called "${input.name}".`);
      throw error;
    }
  }

  async updateGroup(eventId: string, groupId: string, input: GroupInput) {
    try {
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.guestGroup.updateMany({
          where: { id: groupId, eventId },
          data: { name: input.name, side: input.side },
        });
        if (count === 0) invitationNotFound();
        if (input.functionIds) {
          await this.assertOwn(tx, eventId, { functionIds: input.functionIds });
          await tx.groupFunction.deleteMany({ where: { groupId } });
          await tx.groupFunction.createMany({
            data: input.functionIds.map((functionId) => ({ groupId, functionId })),
          });
        }
      });
    } catch (error) {
      if (uniqueViolation(error)) throw new ConflictException(`There is already a group called "${input.name}".`);
      throw error;
    }
  }

  /** Deletes the group and its link. Its guests stay, without the group's functions. */
  async deleteGroup(eventId: string, groupId: string) {
    const { count } = await this.prisma.guestGroup.deleteMany({ where: { id: groupId, eventId } });
    if (count === 0) invitationNotFound();
  }

  // ------------------------------------------------------------------ guests

  /**
   * Adds guests, each with a personal link. A phone number already on the list (or twice in
   * the request) is skipped and reported, so a pasted list can be added again safely.
   */
  async createGuests(eventId: string, inputs: GuestInput[]) {
    return this.prisma.$transaction(async (tx) => {
      const total = await tx.guest.count({ where: { eventId } });
      if (total + inputs.length > guestLimits.guestsPerEvent) {
        throw new BadRequestException(`An invitation can have at most ${guestLimits.guestsPerEvent} guests.`);
      }
      await this.assertOwn(tx, eventId, {
        groupIds: [...new Set(inputs.flatMap(({ groupIds = [] }) => groupIds))],
        functionIds: [...new Set(inputs.flatMap(({ overrides = [] }) => overrides.map(({ functionId }) => functionId)))],
      });

      const phones = inputs.flatMap(({ phone }) => (phone ? [phone] : []));
      const existing = await tx.guest.findMany({
        where: { eventId, phone: { in: phones } },
        select: { name: true, phone: true },
      });
      const taken = new Map(existing.map(({ phone, name }) => [phone!, name]));

      const created: { id: string; name: string }[] = [];
      const skipped: { name: string; phone: string; existingGuest: string }[] = [];
      for (const input of inputs) {
        if (input.phone && taken.has(input.phone)) {
          skipped.push({ name: input.name!, phone: input.phone, existingGuest: taken.get(input.phone)! });
          continue;
        }
        const { groupIds = [], overrides = [], name, ...fields } = input;
        const guest = await tx.guest.create({
          data: {
            eventId,
            name: name!,
            ...fields,
            groups: { create: groupIds.map((groupId) => ({ groupId })) },
            overrides: { create: overrides },
          },
          select: { id: true, name: true },
        });
        await createLink(tx, { eventId, kind: LinkKind.PERSONAL, guestId: guest.id });
        if (input.phone) taken.set(input.phone, guest.name);
        created.push(guest);
      }
      return { created, skipped };
    });
  }

  async updateGuest(eventId: string, guestId: string, input: GuestInput) {
    try {
      await this.prisma.$transaction(async (tx) => {
        const { groupIds, overrides, ...fields } = input;
        const { count } = await tx.guest.updateMany({ where: { id: guestId, eventId }, data: fields });
        if (count === 0) invitationNotFound();
        await this.assertOwn(tx, eventId, {
          groupIds,
          functionIds: overrides?.map(({ functionId }) => functionId),
        });
        if (groupIds) {
          await tx.guestGroupMember.deleteMany({ where: { guestId } });
          await tx.guestGroupMember.createMany({ data: groupIds.map((groupId) => ({ guestId, groupId })) });
        }
        if (overrides) {
          await tx.guestFunctionOverride.deleteMany({ where: { guestId } });
          await tx.guestFunctionOverride.createMany({ data: overrides.map((item) => ({ guestId, ...item })) });
        }
      });
    } catch (error) {
      if (uniqueViolation(error)) throw new ConflictException("Another guest already has this phone number.");
      throw error;
    }
  }

  /** Removes the guest; their personal link stops working at once. */
  async deleteGuest(eventId: string, guestId: string) {
    const { count } = await this.prisma.guest.deleteMany({ where: { id: guestId, eventId } });
    if (count === 0) invitationNotFound();
  }

  /** Replaces a guest's or group's link, for one forwarded to the wrong people. */
  async replaceLink(eventId: string, owner: { guestId: string } | { groupId: string }) {
    return this.prisma.$transaction(async (tx) => {
      const found =
        "guestId" in owner
          ? await tx.guest.count({ where: { id: owner.guestId, eventId } })
          : await tx.guestGroup.count({ where: { id: owner.groupId, eventId } });
      if (!found) invitationNotFound();
      await tx.inviteLink.updateMany({ where: { ...owner, revokedAt: null }, data: { revokedAt: new Date() } });
      const link = await createLink(tx, {
        eventId,
        kind: "guestId" in owner ? LinkKind.PERSONAL : LinkKind.GROUP,
        ...owner,
      });
      return { linkToken: link.token };
    });
  }

  /** Records that the host sent the invitation (for now: tapped "Send on WhatsApp"). */
  async markSent(eventId: string, guestId: string) {
    const link = await this.prisma.inviteLink.findFirst({
      where: { eventId, guestId, revokedAt: null },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    if (!link) invitationNotFound();
    const delivery = await this.prisma.delivery.create({
      data: { eventId, guestId, linkId: link.id, channel: Channel.WHATSAPP_MANUAL, status: "sent" },
      select: { createdAt: true },
    });
    return { lastSentAt: delivery.createdAt };
  }
}
