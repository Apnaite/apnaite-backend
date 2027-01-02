import { FunctionAudience, LinkKind, OverrideAccess } from "../generated/prisma/enums.js";

/**
 * Open, group and personal invitations use this audience rule:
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

/** Exact shared selections do not inherit the open audience. A removed function stays hidden. */
export function selectedFunctionIds(functions: { id: string }[], ids: string[]) {
  return functions.filter(({ id }) => ids.includes(id)).map(({ id }) => id);
}

type Group = { functions: { functionId: string }[] };

/** Guest pages and RSVP requests must resolve the same audience, including individual exclusions. */
export function linkFunctionIds({ event, guest, group, kind, functionIds }: {
  kind: LinkKind;
  functionIds: string[];
  event: { functions: { id: string; audience: FunctionAudience }[] };
  guest: {
    groups: { group: Group }[];
    overrides: { functionId: string; access: OverrideAccess }[];
  } | null;
  group: Group | null;
}) {
  if (kind === LinkKind.SELECTION) return selectedFunctionIds(event.functions, functionIds);
  const groups = guest ? guest.groups.map((membership) => membership.group) : group ? [group] : [];
  return visibleFunctionIds(event.functions, {
    groupFunctionIds: groups.flatMap(({ functions }) => functions.map(({ functionId }) => functionId)),
    overrides: guest?.overrides,
  });
}
