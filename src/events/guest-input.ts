/** Checks what hosts send to the guest-list endpoints. Messages name the field. */
import { BadRequestException } from "@nestjs/common";
import { normalizePhone } from "../auth/phone.js";
import { FunctionAudience, OverrideAccess, Side } from "../generated/prisma/enums.js";
import { object, uuidPattern } from "./event-input.js";

export const guestLimits = {
  groupsPerEvent: 50,
  guestsPerEvent: 2000,
  guestsPerRequest: 500,
  groupName: 60,
  guestName: 85,
  salutation: 120,
  notes: 500,
  people: 20,
} as const;

function fail(path: string, message: string): never {
  throw new BadRequestException(`${path}: ${message}`);
}

function has(fields: Record<string, unknown>, key: string) {
  return fields[key] !== undefined;
}

function text(value: unknown, path: string, max: number, required: boolean) {
  if (value === undefined || value === null || value === "") {
    if (required) fail(path, "Required.");
    return null;
  }
  if (typeof value !== "string") fail(path, "Send text.");
  // Same rule as invitation text: no control characters.
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) fail(path, "Remove control characters.");
  const result = value.trim().replace(/[ \t]+/g, " ");
  if (result.length > max) fail(path, `Use at most ${max} characters.`);
  if (!result && required) fail(path, "Required.");
  return result || null;
}

function count(value: unknown, path: string, min: number, max: number) {
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
    fail(path, `Use a whole number from ${min} to ${max}.`);
  }
  return value as number;
}

function ids(value: unknown, path: string, max: number) {
  if (!Array.isArray(value)) fail(path, "Send a list of ids.");
  if (value.length > max) fail(path, `Send at most ${max}.`);
  const result = value.map((id, index) => {
    if (typeof id !== "string" || !uuidPattern.test(id)) fail(`${path}[${index}]`, "Use a UUID.");
    return id.toLowerCase();
  });
  return [...new Set(result)];
}

function side(value: unknown, path: string) {
  if (typeof value !== "string" || !Object.hasOwn(Side, value)) {
    fail(path, `Use one of ${Object.values(Side).join(", ")}.`);
  }
  return value as Side;
}

export function parseAudience(body: unknown) {
  const { audience } = object(body, "body");
  if (typeof audience !== "string" || !Object.hasOwn(FunctionAudience, audience)) {
    fail("audience", `Use ${Object.values(FunctionAudience).join(" or ")}.`);
  }
  return audience as FunctionAudience;
}

export interface GroupInput {
  name?: string;
  side?: Side;
  functionIds?: string[];
}

/** `partial`: a PATCH, where only the fields sent change. */
export function parseGroup(body: unknown, partial: boolean): GroupInput {
  const fields = object(body, "body");
  const result: GroupInput = {};
  if (!partial || has(fields, "name")) result.name = text(fields.name, "name", guestLimits.groupName, true)!;
  if (has(fields, "side")) result.side = side(fields.side, "side");
  if (has(fields, "functionIds")) result.functionIds = ids(fields.functionIds, "functionIds", 50);
  return result;
}

export interface GuestInput {
  name?: string;
  salutation?: string | null;
  phone?: string | null;
  side?: Side;
  maxAdults?: number;
  maxChildren?: number;
  notes?: string | null;
  groupIds?: string[];
  overrides?: { functionId: string; access: OverrideAccess }[];
}

function overrides(value: unknown, path: string) {
  if (!Array.isArray(value)) fail(path, "Send a list.");
  if (value.length > 50) fail(path, "Send at most 50.");
  const seen = new Set<string>();
  return value.map((item, index) => {
    const fields = object(item, `${path}[${index}]`);
    const [functionId] = ids([fields.functionId], `${path}[${index}].functionId`, 1);
    if (seen.has(functionId)) fail(`${path}[${index}].functionId`, "Each function may appear once.");
    seen.add(functionId);
    const { access } = fields;
    if (typeof access !== "string" || !Object.hasOwn(OverrideAccess, access)) {
      fail(`${path}[${index}].access`, "Use ALLOW or DENY.");
    }
    return { functionId, access: access as OverrideAccess };
  });
}

export function parseGuest(value: unknown, path: string, partial: boolean): GuestInput {
  const fields = object(value, path);
  const result: GuestInput = {};
  if (!partial || has(fields, "name")) {
    result.name = text(fields.name, `${path}.name`, guestLimits.guestName, true)!;
  }
  if (has(fields, "salutation")) {
    result.salutation = text(fields.salutation, `${path}.salutation`, guestLimits.salutation, false);
  }
  if (has(fields, "phone")) {
    const raw = text(fields.phone, `${path}.phone`, 32, false);
    result.phone = raw === null ? null : (normalizePhone(raw) ?? fail(`${path}.phone`, "Use a valid mobile number."));
  }
  if (has(fields, "side")) result.side = side(fields.side, `${path}.side`);
  if (has(fields, "maxAdults")) result.maxAdults = count(fields.maxAdults, `${path}.maxAdults`, 1, guestLimits.people);
  if (has(fields, "maxChildren")) {
    result.maxChildren = count(fields.maxChildren, `${path}.maxChildren`, 0, guestLimits.people);
  }
  if (has(fields, "notes")) result.notes = text(fields.notes, `${path}.notes`, guestLimits.notes, false);
  if (has(fields, "groupIds")) result.groupIds = ids(fields.groupIds, `${path}.groupIds`, guestLimits.groupsPerEvent);
  if (has(fields, "overrides")) result.overrides = overrides(fields.overrides, `${path}.overrides`);
  return result;
}

/** POST /events/:id/guests takes { guests: [...] }: one guest or a pasted list. */
export function parseNewGuests(body: unknown) {
  const { guests } = object(body, "body");
  if (!Array.isArray(guests) || guests.length === 0) fail("guests", "Send at least one guest.");
  if (guests.length > guestLimits.guestsPerRequest) {
    fail("guests", `Send at most ${guestLimits.guestsPerRequest} at a time.`);
  }
  return guests.map((guest, index) => parseGuest(guest, `guests[${index}]`, false));
}
