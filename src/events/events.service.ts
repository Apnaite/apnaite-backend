import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "../generated/prisma/client.js";
import { EventStatus, LinkKind, MemberRole } from "../generated/prisma/enums.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type { EventContent, Story, VenueInput } from "./event-input.js";
import { findTemplate, type TemplateDefinition } from "./templates.js";
import { hashToken, newLinkToken, newManageToken, tokenMatches } from "./tokens.js";

type Tx = Prisma.TransactionClient;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const editorRoles: MemberRole[] = [MemberRole.OWNER, MemberRole.EDITOR];

/** Everything an invitation shows, read back in the same shape hosts send. */
const contentInclude = {
  people: { orderBy: { position: "asc" } },
  primaryVenue: true,
  functions: {
    orderBy: { position: "asc" },
    include: { venue: true, schedule: { orderBy: { position: "asc" } } },
  },
  designs: { where: { isDefault: true }, take: 1 },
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

/** Writes people, venues and functions of a new or emptied event. */
async function writeContent(tx: Tx, eventId: string, content: EventContent) {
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

  for (const [position, item] of content.functions.entries()) {
    const { location, schedule, date, ...fields } = item;
    await tx.eventFunction.create({
      data: {
        eventId,
        position,
        ...fields,
        date: day(date),
        venueId: location ? await venueId(location) : primaryVenueId,
        schedule: { create: schedule.map((entry, index) => ({ position: index, ...entry })) },
      },
    });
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

@Injectable()
export class EventsService {
  private readonly createLimit = createLimitPerHour();

  constructor(private readonly prisma: PrismaService) {}

  /** Saves a new invitation and its open guest link. The manage token is only returned here. */
  async create(
    template: TemplateDefinition,
    content: EventContent,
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
                  customization: content.customization,
                  isDefault: true,
                },
              },
              links: { create: { token: linkToken, kind: LinkKind.OPEN } },
            },
            select: { id: true },
          });
          await writeContent(tx, event.id, content);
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
  async findEditable(eventId: string, access: { manageToken: string | null; userId: string | null }) {
    if (!uuidPattern.test(eventId)) notFound();
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      include: {
        ...contentInclude,
        links: { where: { kind: LinkKind.OPEN, revokedAt: null }, orderBy: { createdAt: "asc" }, take: 1 },
        members: access.userId ? { where: { userId: access.userId } } : false,
      },
    });
    if (!event) notFound();
    const byToken = access.manageToken !== null && tokenMatches(access.manageToken, event.manageTokenHash);
    const byAccount = event.members?.some(({ role }) => editorRoles.includes(role)) ?? false;
    if (!byToken && !byAccount) notFound();

    const templateId = event.designs[0]?.templateId;
    const template = findTemplate(templateId);
    if (!template) throw new Error(`Event ${event.id} uses unknown template ${templateId}`);
    return { event, template };
  }

  /** What the host's edit page shows. */
  manageView({ event, template }: Awaited<ReturnType<EventsService["findEditable"]>>) {
    return {
      id: event.id,
      templateId: template.id,
      status: event.status,
      revision: event.revision,
      linkToken: event.links[0]?.token ?? null,
      createdAt: event.createdAt,
      updatedAt: event.updatedAt,
      ...contentOf(event),
    };
  }

  /** Replaces the content. `revision` must be the one the host started editing from. */
  async replace(eventId: string, revision: number, content: EventContent) {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.event.updateMany({
        where: { id: eventId, revision },
        data: {
          title: content.title,
          date: day(content.date),
          timezone: content.timezone,
          story: storyJson(content.story),
          revision: { increment: 1 },
          primaryVenueId: null,
        },
      });
      if (count === 0) {
        throw new ConflictException(
          "This invitation was changed somewhere else. Reload it to see the latest version.",
        );
      }
      await tx.eventFunction.deleteMany({ where: { eventId } });
      await tx.eventPerson.deleteMany({ where: { eventId } });
      await tx.venue.deleteMany({ where: { eventId } });
      await tx.design.updateMany({
        where: { eventId, isDefault: true },
        data: { customization: content.customization },
      });
      await writeContent(tx, eventId, content);
    });
  }

  /** Deletes the event and everything in it. Its links stop working at once. */
  async remove(eventId: string) {
    await this.prisma.event.delete({ where: { id: eventId } });
  }

  /** What a guest sees through a link. Hidden details (phones not shown, tokens, owners) stay out. */
  async guestView(token: string) {
    const link = await this.prisma.inviteLink.findUnique({
      where: { token },
      include: { design: true, event: { include: contentInclude } },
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
    const template = findTemplate(design?.templateId);
    if (!design || !template) notFound();

    const content = contentOf({ ...event, designs: [design] });
    return {
      template: { id: template.id, format: template.format, version: design.templateVersion },
      link: { kind: link.kind },
      event: { type: event.type, status: event.status, revision: event.revision },
      ...content,
      people: content.people.map(({ phone, showPhone, ...person }) => ({
        ...person,
        phone: showPhone ? phone : null,
      })),
    };
  }

  /** Invitations the user owns or helps edit, newest first. */
  async mine(userId: string) {
    const events = await this.prisma.event.findMany({
      where: { members: { some: { userId } } },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        title: true,
        type: true,
        status: true,
        date: true,
        createdAt: true,
        members: { where: { userId }, select: { role: true } },
        designs: { where: { isDefault: true }, take: 1, select: { templateId: true } },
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
      linkToken: links[0]?.token ?? null,
    }));
  }
}
