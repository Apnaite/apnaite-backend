import { FunctionAudience, OverrideAccess } from "../generated/prisma/enums.js";

/**
 * Which functions someone may see. The one rule, used for the guest page, the host's guest
 * list and every RSVP read or write:
 *
 *   ALL_INVITEES functions ∪ functions of the viewer's groups ∪ ALLOW overrides − DENY overrides
 */
export function visibleFunctionIds(
  functions: { id: string; audience: FunctionAudience }[],
  viewer: {
    groupFunctionIds?: Iterable<string>;
    overrides?: { functionId: string; access: OverrideAccess }[];
  } = {},
) {
  const seen = new Set(
    functions.filter(({ audience }) => audience === FunctionAudience.ALL_INVITEES).map(({ id }) => id),
  );
  for (const id of viewer.groupFunctionIds ?? []) seen.add(id);
  for (const { functionId, access } of viewer.overrides ?? []) {
    if (access === OverrideAccess.ALLOW) seen.add(functionId);
    else seen.delete(functionId);
  }
  // Only functions that still exist, in the event's order.
  return functions.filter(({ id }) => seen.has(id)).map(({ id }) => id);
}

type Group = { functions: { functionId: string }[] };

/** Guest pages and RSVP requests must resolve the same audience, including individual exclusions. */
export function linkFunctionIds({ event, guest, group }: {
  event: { functions: { id: string; audience: FunctionAudience }[] };
  guest: {
    groups: { group: Group }[];
    overrides: { functionId: string; access: OverrideAccess }[];
  } | null;
  group: Group | null;
}) {
  const groups = guest ? guest.groups.map((membership) => membership.group) : group ? [group] : [];
  return visibleFunctionIds(event.functions, {
    groupFunctionIds: groups.flatMap(({ functions }) => functions.map(({ functionId }) => functionId)),
    overrides: guest?.overrides,
  });
}
