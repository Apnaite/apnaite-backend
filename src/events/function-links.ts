import type { Prisma } from "../generated/prisma/client.js";
import { EventType, FunctionAudience, FunctionKind, LinkKind } from "../generated/prisma/enums.js";
import { newLinkToken } from "./tokens.js";

type Schedule = {
  type: EventType;
  date: Date | null;
  functions: { id: string; kind: FunctionKind; date: Date | null }[];
};

type Choice = { kind: "ALL" | "FRIENDS" | "MAIN"; functionIds: string[] };

/** Keep invitation order for display, even if the ceremony was entered before the other functions. */
export function suggestedFunctions({ type, date, functions }: Schedule): Choice[] {
  if (!functions.length) return [];
  const primary = functions.find((item) => String(item.kind) === type)
    ?? functions.find((item) => item.kind === FunctionKind.WEDDING)
    ?? functions.find((item) => date && item.date?.getTime() === date.getTime())
    ?? functions[0];
  const choices: Choice[] = [{ kind: "ALL", functionIds: functions.map((item) => item.id) }];
  if (functions.length > 2) {
    const others = functions.filter((item) => item !== primary);
    const extra = others.find((item) => item.kind === FunctionKind.HALDI)
      ?? others.find((item) => item.kind === FunctionKind.SANGEET)
      ?? others.find((item) => item.kind === FunctionKind.RECEPTION)
      ?? others[0];
    choices.push({
      kind: "FRIENDS",
      functionIds: functions.filter((item) => item === primary || item === extra).map((item) => item.id),
    });
  }
  if (functions.length > 1) choices.push({ kind: "MAIN", functionIds: [primary.id] });
  return choices;
}

/** Resolve or issue real links on the host's first visit. Never change another link's audience. */
export async function ensureFunctionLinks(tx: Prisma.TransactionClient, eventId: string) {
  // Serialise simultaneous opens and schedule edits. Never trust a client-provided list of IDs.
  await tx.$queryRaw`SELECT id FROM events WHERE id = ${eventId}::uuid FOR UPDATE`;
  const event = await tx.event.findUniqueOrThrow({
    where: { id: eventId },
    select: {
      type: true, date: true,
      functions: {
        orderBy: { position: "asc" },
        select: { id: true, date: true, kind: true, audience: true },
      },
      links: {
        where: {
          kind: { in: [LinkKind.OPEN, LinkKind.SELECTION] }, revokedAt: null,
          OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        },
        orderBy: { createdAt: "asc" },
        select: { token: true, kind: true, functionIds: true },
      },
    },
  });
  const allPublic = event.functions.every((item) => item.audience === FunctionAudience.ALL_INVITEES);
  const open = allPublic ? event.links.find((link) => link.kind === LinkKind.OPEN) : undefined;
  const links = [];
  for (const choice of suggestedFunctions(event)) {
    // Reuse the original guest link only when it shows the full celebration.
    const existing = choice.kind === "ALL" && open ? open : event.links.find((link) =>
      link.kind === LinkKind.SELECTION &&
      link.functionIds.length === choice.functionIds.length &&
      choice.functionIds.every((id) => link.functionIds.includes(id)),
    );
    const link = existing ?? await tx.inviteLink.create({
      data: { eventId, token: newLinkToken(), kind: LinkKind.SELECTION, functionIds: choice.functionIds },
      select: { token: true },
    });
    links.push({ ...choice, linkToken: link.token });
  }
  return { links };
}

/** Once withdrawn, access via an old selection cannot return when a host reuses an ID. */
export async function removeFromSelections(tx: Prisma.TransactionClient, eventId: string, ids: string[]) {
  if (!ids.length) return;
  await tx.$executeRaw`
    UPDATE invite_links
    SET function_ids = ARRAY(
      SELECT item FROM unnest(function_ids) AS item WHERE item <> ALL(${ids}::uuid[])
    )
    WHERE event_id = ${eventId}::uuid AND kind = 'SELECTION' AND function_ids && ${ids}::uuid[]
  `;
}
