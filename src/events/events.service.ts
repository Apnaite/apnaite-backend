import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "../generated/prisma/client.js";
import { DesignFormat, EventStatus, LinkKind, MemberRole } from "../generated/prisma/enums.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { parseEventContent, uuidPattern, type EventContent, type Story, type VenueInput } from "./event-input.js";
import { audioDetails, availableAudio, resolveMusic, savedAudio } from "./audio.js";
import { activeTemplates, likeCount, likeFields, lockActiveTemplate, templateDefinition } from "./templates.js";
import { removeFromSelections } from "./function-links.js";
import { linkFunctionIds } from "./visibility.js";
import { EventAccess, type Credentials } from "./event-access.js";
import { hashToken, newLinkToken, newManageToken } from "./tokens.js";

type Tx = Prisma.TransactionClient;


/** Everything an invitation shows, read back in the same shape hosts send. */
const contentInclude = {
  people: { orderBy: { position: "asc" } },
  primaryVenue: true,
  functions: {
    orderBy: { position: "asc" },
    include: { venue: true, schedule: { orderBy: { position: "asc" } } },
  },
  designs: { where: { isDefault: true }, take: 1, include: { template: true } },
} satisfies Prisma.EventInclude;

type EventWithContent = Prisma.EventGetPayload<{ include: typeof contentInclude }>;
type VenueRecord = EventWithContent["functions"][number]["venue"];

export function createLimitPerHour() {
  const value = Number(process.env.EVENT_CREATE_LIMIT_PER_HOUR ?? "20");
  if (!Number.isInteger(value) || value < 1) {
    throw new Error("EVENT_CREATE_LIMIT_PER_HOUR must be a whole number above 0.");
  }
  return value;
}

const day = (value: string | null) => (value ? new Date(`${value}T00:00:00Z`) : null);
const dayText = (value: Date | null) => value?.toISOString().slice(0, 10) ?? null;

function venueOut(venue: VenueRecord) {
  return venue ? { name: venue.name, address: venue.address, mapUrl: venue.mapUrl } : null;
}

function notFound(): never {
  throw new NotFoundException("This invitation doesn't exist or this link can't open it.");
}

/**
 * Writes people, venues and functions. People and venues are replaced; functions are matched
 * by id, so a function keeps its id, audience and guest access across edits. Functions not in
 * `content` are deleted.
 */
async function writeContent(tx: Tx, eventId: string, content: EventContent) {
  await tx.eventPerson.deleteMany({ where: { eventId } });
  await tx.venue.deleteMany({ where: { eventId } });

  const venueKey = ({ name, address, mapUrl }: VenueInput) => JSON.stringify([name, address, mapUrl]);
  const venueIds = new Map<string, string>();
  async function venueId(venue: VenueInput) {
    const key = venueKey(venue);
    let id = venueIds.get(key);
    if (!id) {
      ({ id } = await tx.venue.create({ data: { eventId, ...venue }, select: { id: true } }));
      venueIds.set(key, id);
    }
    return id;
  }

  const primaryVenueId = content.venue ? await venueId(content.venue) : null;
  await tx.event.update({ where: { id: eventId }, data: { primaryVenueId } });

  await tx.eventPerson.createMany({
    data: content.people.map((person, position) => ({ eventId, position, ...person })),
  });

  const sentIds = content.functions.flatMap(({ id }) => (id ? [id] : []));
  const known = await tx.eventFunction.findMany({
    where: { OR: [{ eventId }, { id: { in: sentIds } }] },
    select: { id: true, eventId: true },
  });
  if (known.some((item) => item.eventId !== eventId)) {
    throw new BadRequestException("functions: An id belongs to another invitation.");
  }
  const existing = new Set(known.map(({ id }) => id));
  const removed = [...existing].filter((id) => !sentIds.includes(id));
  if (removed.length) {
    await removeFromSelections(tx, eventId, removed);
    await tx.eventFunction.deleteMany({ where: { eventId, id: { in: removed } } });
  }

  for (const [position, item] of content.functions.entries()) {
    const { id, location, schedule, date, ...fields } = item;
    const data = {
      position,
      ...fields,
      date: day(date),
      venueId: location ? await venueId(location) : primaryVenueId,
    };
    const steps = schedule.map((entry, index) => ({ position: index, ...entry }));
    if (id && existing.has(id)) {
      await tx.functionScheduleItem.deleteMany({ where: { functionId: id } });
      await tx.eventFunction.update({ where: { id }, data: { ...data, schedule: { create: steps } } });
    } else {
      await tx.eventFunction.create({
        data: { ...(id ? { id } : {}), eventId, ...data, schedule: { create: steps } },
      });
    }
  }
}

/** The invitation's content, as hosts send it. */
function contentOf(event: EventWithContent) {
  const primaryVenueId = event.primaryVenueId;
  return {
    title: event.title,
    date: dayText(event.date),
    timezone: event.timezone,
    story: (event.story as Story | null) ?? null,
    people: event.people.map(({ role, displayName, fullName, relation, phone, showPhone }) => ({
      role,
      displayName,
      fullName,
      relation,
      phone,
      showPhone,
    })),
    venue: venueOut(event.primaryVenue),
    functions: event.functions.map((item) => ({
      id: item.id,
      name: item.name,
      kind: item.kind,
      date: dayText(item.date),
      startTime: item.startTime,
      endTime: item.endTime,
      description: item.description,
      dressCode: item.dressCode,
      // Functions at the main venue have no location of their own.
      location: item.venueId && item.venueId !== primaryVenueId ? venueOut(item.venue) : null,
      schedule: item.schedule.map(({ time, title, note }) => ({ time, title, note })),
      status: item.status,
      statusNote: item.statusNote,
    })),
    customization: (event.designs[0]?.customization as EventContent["customization"]) ?? {},
  };
}

const storyJson = (story: Story | null) =>
  story ? ({ ...story } satisfies Prisma.InputJsonObject) : Prisma.DbNull;

function uniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/** Both full edits and privacy changes must win the same revision check before touching the design. */
async function advanceRevision(
  tx: Tx,
  eventId: string,
  revision: number,
  fields: Prisma.EventUncheckedUpdateManyInput = {},
) {
  const { count } = await tx.event.updateMany({
    where: { id: eventId, revision, status: { not: EventStatus.DELETED } },
    data: { ...fields, revision: { increment: 1 } },
  });
  if (count === 0) {
    throw new ConflictException("This invitation was changed somewhere else. Reload it to see the latest version.");
  }
}

@Injectable()
export class EventsService {
  private readonly createLimit = createLimitPerHour();

  constructor(private readonly prisma: PrismaService) {}

  async templates() {
    const templates = await this.prisma.template.findMany({
      where: activeTemplates,
      include: { audio: availableAudio, ...likeFields },
      orderBy: [{ title: "asc" }, { slug: "asc" }],
    });
    return templates.map((template) => ({
      ...templateDefinition(template),
      likeCount: likeCount(template),
      starterLikes: template.likeSeed?.baseCount ?? 0,
      audioTracks: template.audio.map(audioDetails),
    }));
  }

  /** Saves a new invitation and its open guest link. The initial manage token is shown once. */
  async create(
    templateKey: string,
    body: unknown,
    { ip, userId }: { ip: string | null; userId: string | null },
  ) {
    if (ip) {
      const since = new Date(Date.now() - 60 * 60 * 1000);
      const recent = await this.prisma.event.count({ where: { createdIp: ip, createdAt: { gt: since } } });
      if (recent >= this.createLimit) {
        throw new HttpException(
          { statusCode: 429, message: "Too many invitations from this network. Try again in an hour." },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    const manageToken = newManageToken();
    for (let attempt = 1; ; attempt++) {
      const linkToken = newLinkToken();
      try {
        const eventId = await this.prisma.$transaction(async (tx) => {
          const templateId = await lockActiveTemplate(tx, templateKey);
          if (!templateId) throw new BadRequestException("templateId: Use an active design from GET /api/templates.");
          const template = templateDefinition(await tx.template.findUniqueOrThrow({ where: { id: templateId } }));
          if (template.format !== DesignFormat.ANIMATED && template.format !== DesignFormat.TWO_PAGE) {
            throw new BadRequestException("templateId: Video invitations use the film editor.");
          }
          const content = parseEventContent(body, template);
          const music = await resolveMusic(tx, templateId, content.customization.music);
          const event = await tx.event.create({
            data: {
              type: template.occasions[0],
              title: content.title,
              date: day(content.date),
              timezone: content.timezone,
              story: storyJson(content.story),
              manageTokenHash: hashToken(manageToken),
              createdIp: ip,
              status: EventStatus.PUBLISHED,
              publishedAt: new Date(),
              ...(userId ? { members: { create: { userId, role: MemberRole.OWNER } } } : {}),
              designs: {
                create: {
                  templateId: template.id,
                  templateVersion: template.version,
                  customization: {
                    ...(template.format === DesignFormat.ANIMATED && { showPreviewDetails: true }),
                    ...content.customization,
                    music,
                  },
                  isDefault: true,
                },
              },
              links: { create: { token: linkToken, kind: LinkKind.OPEN } },
            },
            select: { id: true },
          });
          await writeContent(tx, event.id, content);
          // The draft the host was filling in for this design is now this invitation.
          if (userId) await tx.draft.deleteMany({ where: { userId, templateId: template.id } });
          return event.id;
        });
        return { eventId, manageToken, linkToken, revision: 1 };
      } catch (error) {
        // A repeated link token is a 1 in 2^60 event; draw another.
        if (!uniqueViolation(error) || attempt === 3) throw error;
      }
    }
  }

  /**
   * Finds an event the caller may edit: with its manage token, or as a logged-in owner/editor.
   * Unknown events and wrong tokens get the same 404, so links can't be probed.
   */
  async findEditable(eventId: string, access: Credentials) {
    if (!uuidPattern.test(eventId)) notFound();
    const event = await this.prisma.event.findFirst({
      where: { id: eventId, status: { not: EventStatus.DELETED } },
      include: {
        ...contentInclude,
        links: { where: { kind: LinkKind.OPEN, revokedAt: null }, orderBy: { createdAt: "asc" }, take: 1 },
        members: access.userId ? { where: { userId: access.userId } } : false,
      },
    });
    if (!event || !EventAccess.allows(access, event)) notFound();

    // A host can still edit a previously published design after it leaves the catalog.
    const template = event.designs[0]?.template;
    if (!template) notFound();
    return { event, template: templateDefinition(template) };
  }

  /** A session owner can replace a lost edit link. Never accept the previous key as proof of ownership. */
  async rotateManageLink(eventId: string, userId: string) {
    if (!uuidPattern.test(eventId) || !userId) notFound();
    const manageToken = newManageToken();
    const { count } = await this.prisma.event.updateMany({
      where: {
        id: eventId,
        status: { not: EventStatus.DELETED },
        members: { some: { userId, role: MemberRole.OWNER } },
      },
      data: { manageTokenHash: hashToken(manageToken) },
    });
    if (count !== 1) notFound();
    return { manageToken };
  }

  /** What the host's edit page shows. */
  async manageView({ event, template }: Awaited<ReturnType<EventsService["findEditable"]>>) {
    const content = contentOf(event);
    const assignments = await this.prisma.templateAudio.findMany({
      ...availableAudio,
      where: { ...availableAudio.where, templateId: template.id },
    });
    const audioTracks = assignments.map(audioDetails);
    const { music } = content.customization;
    if (music && !audioTracks.some((track) => track.slug === music)) {
      audioTracks.push(...await savedAudio(this.prisma, template.id, music));
    }
    return {
      audioTracks,
      id: event.id,
      canRotateManageLink: event.members?.some(({ role }) => role === MemberRole.OWNER) ?? false,
      templateId: template.id,
      templateSlug: template.slug,
      status: event.status,
      revision: event.revision,
      linkToken: event.links[0]?.token ?? null,
      createdAt: event.createdAt,
      updatedAt: event.updatedAt,
      ...content,
    };
  }

  /** A link preview toggle never rewrites people, venues, functions or the saved audio choice. */
  async updateLinkPreview(eventId: string, revision: number, showPreviewDetails: boolean) {
    return this.prisma.$transaction(async (tx) => {
      await advanceRevision(tx, eventId, revision);
      const design = await tx.design.findFirst({
        where: { eventId, isDefault: true },
        select: { id: true, customization: true, template: { select: { format: true } } },
      });
      if (!design) notFound();
      if (design.template.format !== DesignFormat.ANIMATED) {
        throw new BadRequestException("Link preview settings require an animated invitation.");
      }
      const customization = design.customization as EventContent["customization"];
      await tx.design.update({
        where: { id: design.id },
        data: { customization: { ...customization, showPreviewDetails } },
      });
      return { revision: revision + 1, showPreviewDetails };
    });
  }

  /** Replaces the content. `revision` must be the one the host started editing from. */
  async replace(eventId: string, revision: number, content: EventContent) {
    await this.prisma.$transaction(async (tx) => {
      await advanceRevision(tx, eventId, revision, {
        title: content.title,
        date: day(content.date),
        timezone: content.timezone,
        story: storyJson(content.story),
        primaryVenueId: null,
      });
      const design = await tx.design.findFirstOrThrow({
        where: { eventId, isDefault: true },
        select: { id: true, templateId: true, customization: true },
      });
      const previous = design.customization as EventContent["customization"];
      const music = await resolveMusic(tx, design.templateId, content.customization.music, previous?.music);
      // Older clients may omit the preference. Never apply the creation default on edit.
      const customization = { ...content.customization, music };
      if (customization.showPreviewDetails === undefined && typeof previous?.showPreviewDetails === "boolean") {
        customization.showPreviewDetails = previous.showPreviewDetails;
      }
      await tx.design.update({
        where: { id: design.id },
        data: { customization },
      });
      await writeContent(tx, eventId, content);
    });
  }

  /**
   * Marks the event deleted; nothing is removed from the database. Its links, edit link and
   * place in My invitations stop working at once, because every lookup skips DELETED events.
   */
  async remove(eventId: string) {
    await this.prisma.event.updateMany({
      where: { id: eventId, status: { not: EventStatus.DELETED } },
      data: { status: EventStatus.DELETED, deletedAt: new Date() },
    });
  }

  /** What a guest sees through a link. Hidden details (phones not shown, tokens, owners) stay out. */
  /**
   * What a guest sees through a link: only the functions that link may see (see
   * visibility.ts). Hidden functions, group names, other guests, tokens and owners stay out.
   */
  async guestView(token: string) {
    const link = await this.prisma.inviteLink.findUnique({
      where: { token },
      include: {
        design: { include: { template: true } },
        event: { include: contentInclude },
        guest: {
          include: {
            groups: { select: { group: { select: { functions: { select: { functionId: true } } } } } },
            overrides: { select: { functionId: true, access: true } },
          },
        },
        group: { select: { functions: { select: { functionId: true } } } },
      },
    });
    const now = new Date();
    if (
      !link ||
      link.revokedAt ||
      (link.expiresAt && link.expiresAt <= now) ||
      link.event.status !== EventStatus.PUBLISHED
    ) {
      notFound();
    }
    const { event } = link;
    const design = link.design ?? event.designs[0];
    if (!design) notFound();
    const { template } = design;

    const { guest } = link;
    const seen = new Set(linkFunctionIds(link));

    const content = contentOf({ ...event, designs: [design] });
    const { galleryUrl, music, showPreviewDetails } = content.customization;
    return {
      template: { id: template.id, slug: template.slug, format: template.format, version: design.templateVersion },
      audioTracks: await savedAudio(this.prisma, template.id, music),
      link: { kind: link.kind },
      // Personal links greet the guest; group names ("Far relatives") are never shown.
      viewer: guest
        ? {
            name: guest.name,
            greeting: guest.salutation ?? guest.name,
            maxAdults: guest.maxAdults,
            maxChildren: guest.maxChildren,
          }
        : null,
      event: { type: event.type, status: event.status, revision: event.revision },
      ...content,
      // The inviting side is editor state. Legacy invitations without a saved setting stay private.
      customization: {
        ...(galleryUrl && { galleryUrl }),
        ...(music && { music }),
        ...(template.format === DesignFormat.ANIMATED && { showPreviewDetails: showPreviewDetails === true }),
      },
      functions: content.functions.filter(({ id }) => seen.has(id)),
      people: content.people.map(({ phone, showPhone, ...person }) => ({
        ...person,
        phone: showPhone ? phone : null,
      })),
    };
  }

  /** Counts a guest opening their link in a browser (the page reports it after loading). */
  async markOpened(token: string) {
    const now = new Date();
    await this.prisma.$executeRaw`
      UPDATE invite_links
      SET open_count = open_count + 1,
          last_opened_at = ${now},
          first_opened_at = COALESCE(first_opened_at, ${now})
      WHERE token = ${token} AND revoked_at IS NULL`;
  }

  /** Invitations the user owns or helps edit, newest first. */
  async mine(userId: string) {
    const events = await this.prisma.event.findMany({
      where: { members: { some: { userId } }, status: { not: EventStatus.DELETED } },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        title: true,
        type: true,
        status: true,
        revision: true,
        date: true,
        createdAt: true,
        members: { where: { userId }, select: { role: true } },
        designs: {
          where: { isDefault: true },
          take: 1,
          select: { templateId: true, customization: true, template: { select: { slug: true } } },
        },
        links: {
          where: { kind: LinkKind.OPEN, revokedAt: null },
          orderBy: { createdAt: "asc" },
          take: 1,
          select: { token: true },
        },
      },
    });
    return events.map(({ members, designs, links, date, ...event }) => ({
      ...event,
      date: dayText(date),
      role: members[0].role,
      templateId: designs[0]?.templateId ?? null,
      templateSlug: designs[0]?.template.slug ?? null,
      showPreviewDetails: (designs[0]?.customization as EventContent["customization"])?.showPreviewDetails === true,
      linkToken: links[0]?.token ?? null,
    }));
  }
}
