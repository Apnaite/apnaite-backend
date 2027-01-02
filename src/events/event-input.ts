/**
 * Checks the invitation content hosts send (POST and PUT /api/events) and turns it into
 * clean values. Every message names the field, for example "functions[1].name: …".
 */
import { BadRequestException } from "@nestjs/common";
import { DesignFormat, FunctionKind, PersonRole } from "../generated/prisma/enums.js";
import type { TemplateDefinition } from "./templates.js";

export const limits = {
  title: 120,
  music: 96,
  people: 12,
  personName: 85,
  relation: 120,
  venueName: 100,
  address: 180,
  url: 256,
  functions: 20,
  functionName: 64,
  description: 140,
  dressCode: 80,
  scheduleItems: 12,
  scheduleTitle: 140,
  scheduleNote: 140,
  hosts: 120,
  blessing: 85,
  note: 160,
  travel: 320,
} as const;

export interface VenueInput {
  name: string;
  address: string | null;
  mapUrl: string | null;
}

export interface PersonInput {
  role: PersonRole;
  displayName: string;
  fullName: string | null;
  relation: string | null;
  /** Digits with country code, for example 919876543210. */
  phone: string | null;
  showPhone: boolean;
}

export interface ScheduleItemInput {
  time: string | null;
  title: string;
  note: string | null;
}

export interface FunctionInput {
  /**
   * Keeps a function the same across edits, so guest access (and RSVPs) stay attached.
   * Editors may also choose the id of a new function. Null: the server picks one.
   */
  id: string | null;
  name: string;
  kind: FunctionKind;
  /** YYYY-MM-DD */
  date: string;
  /** HH:mm */
  startTime: string;
  endTime: string | null;
  description: string | null;
  dressCode: string | null;
  /** Where it happens, when not at the main venue. */
  location: VenueInput | null;
  schedule: ScheduleItemInput[];
}

export interface Story {
  family?: { hosts: string; blessings: [string, string] };
  note?: string;
  travel?: string;
}

export interface EventContent {
  title: string;
  /** Main date shown on covers, YYYY-MM-DD. */
  date: string | null;
  timezone: string;
  story: Story | null;
  people: PersonInput[];
  venue: VenueInput | null;
  functions: FunctionInput[];
  customization: {
    galleryUrl?: string;
    music?: string;
    invitingSide?: "bride" | "groom";
    showPreviewDetails?: boolean;
  };
}

type Fields = Record<string, unknown>;

function fail(path: string, message: string): never {
  throw new BadRequestException(`${path}: ${message}`);
}

export function object(value: unknown, path: string): Fields {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(path, "Send an object.");
  return value as Fields;
}

function array(value: unknown, path: string, max: number) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) fail(path, "Send a list.");
  if (value.length > max) fail(path, `Send at most ${max}.`);
  return value as unknown[];
}

/** Trimmed text, or null when empty or absent. */
export function optionalText(value: unknown, path: string, max: number) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") fail(path, "Send text.");
  // Postgres text can't hold NUL, and other control characters have no place on an invitation.
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
    fail(path, "Remove control characters.");
  }
  const text = value.trim();
  if (text.length > max) fail(path, `Use at most ${max} characters.`);
  return text || null;
}

export function text(value: unknown, path: string, max: number) {
  return optionalText(value, path, max) ?? fail(path, "Required.");
}

export function isDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  const year = day.getUTCFullYear();
  return !Number.isNaN(day.valueOf()) && day.toISOString().startsWith(value) && year >= 2000 && year <= 2100;
}

function date(value: unknown, path: string) {
  if (!isDate(value)) fail(path, "Use a date as YYYY-MM-DD.");
  return value;
}

function time(value: unknown, path: string) {
  if (typeof value !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    fail(path, "Use a 24-hour time as HH:mm.");
  }
  return value;
}

function optionalTime(value: unknown, path: string) {
  return value === undefined || value === null || value === "" ? null : time(value, path);
}

function url(value: unknown, path: string, mapsOnly: boolean) {
  const raw = optionalText(value, path, limits.url);
  if (!raw) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    fail(path, "Use a full https:// link.");
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port) {
    fail(path, "Use a full https:// link.");
  }
  if (mapsOnly) {
    const { hostname, pathname } = parsed;
    const isMaps =
      hostname === "maps.app.goo.gl" ||
      hostname === "maps.google.com" ||
      (["google.com", "www.google.com", "goo.gl"].includes(hostname) && /^\/maps(?:\/|$)/.test(pathname));
    if (!isMaps) fail(path, "Use a link copied from Google Maps.");
  }
  if (parsed.href.length > limits.url) fail(path, `Use at most ${limits.url} characters.`);
  return parsed.href;
}

/** "+91 98765-43210" → "919876543210"; null when empty. */
function phone(value: unknown, path: string) {
  const raw = optionalText(value, path, 28);
  if (!raw) return null;
  const digits = raw.replace(/\D/g, "");
  if (!/^\+?[\d ()-]+$/.test(raw) || !/^[1-9]\d{7,14}$/.test(digits)) {
    fail(path, "Use a phone number with its country code.");
  }
  return digits;
}

function oneOf<T extends string>(value: unknown, path: string, options: Record<string, T>, fallback?: T) {
  if ((value === undefined || value === null) && fallback) return fallback;
  if (typeof value !== "string" || !Object.hasOwn(options, value)) {
    fail(path, `Use one of ${Object.values(options).join(", ")}.`);
  }
  return options[value];
}

export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function optionalId(value: unknown, path: string) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || !uuidPattern.test(value)) fail(path, "Use a UUID.");
  return value.toLowerCase();
}

function timezone(value: unknown) {
  if (value === undefined || value === null) return "Asia/Kolkata";
  if (typeof value !== "string" || value.length > 64) fail("timezone", "Use an IANA time zone.");
  try {
    return new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    fail("timezone", "Use an IANA time zone such as Asia/Kolkata.");
  }
}

function venue(value: unknown, path: string, required: boolean): VenueInput | null {
  if (value === undefined || value === null) {
    if (required) fail(path, "Required.");
    return null;
  }
  const fields = object(value, path);
  const result = {
    name: text(fields.name, `${path}.name`, limits.venueName),
    address: optionalText(fields.address, `${path}.address`, limits.address),
    mapUrl: url(fields.mapUrl, `${path}.mapUrl`, true),
  };
  if (required && !result.address) fail(`${path}.address`, "Required.");
  return result;
}

const kindPatterns: [FunctionKind, RegExp][] = [
  [FunctionKind.RECEPTION, /reception/i],
  [FunctionKind.HALDI, /haldi|pithi|mayun|ubtan/i],
  [FunctionKind.MEHENDI, /meh[ae]?n?di|mehndi|henna/i],
  [FunctionKind.SANGEET, /sangee?t|sangit/i],
  [FunctionKind.COCKTAIL, /cocktail/i],
  [FunctionKind.ROKA, /roka/i],
  [FunctionKind.ENGAGEMENT, /engagement|sagai|ring ceremony/i],
  [FunctionKind.TILAK, /tilak/i],
  [FunctionKind.BARAAT, /baa?raa?t/i],
  [FunctionKind.WEDDING, /wedding|pheras?|vivah|shaadi|nikah|anand karaj|lagan/i],
  [FunctionKind.PUJA, /puja|pooja|havan|griha pravesh/i],
  [FunctionKind.PARTY, /party|birthday|celebration/i],
];

/** Guesses the kind from the name when the host doesn't choose one: "Haldi & brunch" → HALDI. */
export function functionKind(name: string) {
  return kindPatterns.find(([, pattern]) => pattern.test(name))?.[0] ?? FunctionKind.CUSTOM;
}

function scheduleItem(value: unknown, path: string): ScheduleItemInput {
  const fields = object(value, path);
  return {
    time: optionalTime(fields.time, `${path}.time`),
    title: text(fields.title, `${path}.title`, limits.scheduleTitle),
    note: optionalText(fields.note, `${path}.note`, limits.scheduleNote),
  };
}

function eventFunction(value: unknown, path: string): FunctionInput {
  const fields = object(value, path);
  const name = text(fields.name, `${path}.name`, limits.functionName);
  return {
    id: optionalId(fields.id, `${path}.id`),
    name,
    kind: oneOf(fields.kind, `${path}.kind`, FunctionKind, functionKind(name)),
    date: date(fields.date, `${path}.date`),
    startTime: time(fields.startTime, `${path}.startTime`),
    endTime: optionalTime(fields.endTime, `${path}.endTime`),
    description: optionalText(fields.description, `${path}.description`, limits.description),
    dressCode: optionalText(fields.dressCode, `${path}.dressCode`, limits.dressCode),
    location: venue(fields.location, `${path}.location`, false),
    schedule: array(fields.schedule, `${path}.schedule`, limits.scheduleItems).map((item, index) =>
      scheduleItem(item, `${path}.schedule[${index}]`),
    ),
  };
}

function person(value: unknown, path: string): PersonInput {
  const fields = object(value, path);
  const result = {
    role: oneOf(fields.role, `${path}.role`, PersonRole),
    displayName: text(fields.displayName, `${path}.displayName`, limits.personName),
    fullName: optionalText(fields.fullName, `${path}.fullName`, limits.personName),
    relation: optionalText(fields.relation, `${path}.relation`, limits.relation),
    phone: phone(fields.phone, `${path}.phone`),
    showPhone: fields.showPhone === true,
  };
  if (result.showPhone && !result.phone) fail(`${path}.phone`, "Required when showPhone is true.");
  return result;
}

function story(value: unknown, template: TemplateDefinition): Story | null {
  if (value === undefined || value === null) return null;
  const fields = object(value, "story");
  const result: Story = {};
  if (fields.family !== undefined && fields.family !== null) {
    if (!template.rules.family) fail("story.family", `${template.title} doesn't show a family message.`);
    const family = object(fields.family, "story.family");
    const blessings = array(family.blessings, "story.family.blessings", 2);
    if (blessings.length !== 2) fail("story.family.blessings", "Send two lines (either may be empty).");
    result.family = {
      hosts: optionalText(family.hosts, "story.family.hosts", limits.hosts) ?? "",
      blessings: [
        optionalText(blessings[0], "story.family.blessings[0]", limits.blessing) ?? "",
        optionalText(blessings[1], "story.family.blessings[1]", limits.blessing) ?? "",
      ],
    };
  }
  const note = optionalText(fields.note, "story.note", limits.note);
  if (note) result.note = note;
  const travel = optionalText(fields.travel, "story.travel", limits.travel);
  if (travel) result.travel = travel;
  return Object.keys(result).length ? result : null;
}

/** Checks a whole invitation for `template`. Throws 400 naming the first bad field. */
export function parseEventContent(body: unknown, template: TemplateDefinition): EventContent {
  const fields = object(body, "body");
  const functions = array(fields.functions, "functions", limits.functions).map((item, index) =>
    eventFunction(item, `functions[${index}]`),
  );
  const ids = functions.flatMap(({ id }) => (id ? [id] : []));
  if (new Set(ids).size !== ids.length) fail("functions", "Each function id may appear once.");
  const { minFunctions, maxFunctions } = template;
  if (functions.length < minFunctions || (maxFunctions !== null && functions.length > maxFunctions)) {
    const range =
      maxFunctions === minFunctions ? `exactly ${minFunctions}` : `${minFunctions} to ${maxFunctions ?? "any number of"}`;
    fail("functions", `${template.title} shows ${range} function${maxFunctions === 1 ? "" : "s"}.`);
  }

  const people = array(fields.people, "people", limits.people).map((item, index) =>
    person(item, `people[${index}]`),
  );
  const { celebrants } = template.rules;
  if (celebrants && people.filter(({ role }) => role === PersonRole.CELEBRANT).length !== celebrants) {
    fail("people", `${template.title} needs ${celebrants} people with the role CELEBRANT.`);
  }

  const customization = object(fields.customization ?? {}, "customization");
  const { invitingSide, showPreviewDetails } = customization;
  if (invitingSide !== undefined && (
    template.format !== DesignFormat.ANIMATED || (invitingSide !== "bride" && invitingSide !== "groom")
  )) {
    fail("customization.invitingSide", "Choose bride or groom for an animated invitation.");
  }
  if (showPreviewDetails !== undefined && (
    template.format !== DesignFormat.ANIMATED || typeof showPreviewDetails !== "boolean"
  )) {
    fail("customization.showPreviewDetails", "Send true or false for an animated invitation.");
  }
  const music = customization.music;
  // The write transaction checks the actual assignment, including any previously pinned track.
  if (music !== undefined && (
    (template.format !== DesignFormat.ANIMATED && template.format !== DesignFormat.TWO_PAGE) ||
    typeof music !== "string" || music.length > limits.music || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(music)
  )) {
    fail("customization.music", "Send a track slug from this design or none for silence.");
  }
  const galleryUrl = url(customization.galleryUrl, "customization.galleryUrl", false);
  if (galleryUrl && !template.rules.gallery) {
    fail("customization.galleryUrl", `${template.title} doesn't show a photo album.`);
  }

  return {
    title: text(fields.title, "title", limits.title),
    date: fields.date === undefined || fields.date === null ? null : date(fields.date, "date"),
    timezone: timezone(fields.timezone),
    story: story(fields.story, template),
    people,
    venue: venue(fields.venue, "venue", true),
    functions,
    customization: {
      ...(galleryUrl && { galleryUrl }),
      ...(music && { music }),
      ...(invitingSide && { invitingSide }),
      ...(showPreviewDetails !== undefined && { showPreviewDetails }),
    },
  };
}
