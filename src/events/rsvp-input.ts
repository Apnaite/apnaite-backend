import { BadRequestException } from "@nestjs/common";
import { object, optionalText, text, uuidPattern } from "./event-input.js";
import { guestLimits } from "./guest-input.js";
import { hashToken } from "./tokens.js";

const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** A shared URL is public to many households. The private key travels only in a header. */
export function browserKeyHash(value?: string) {
  if (value === undefined) return null;
  if (!uuidV4.test(value)) throw new BadRequestException("X-RSVP-Key: Use a random UUID v4.");
  return hashToken(value.toLowerCase());
}

function count(value: unknown, path: string, max: number) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > max) {
    throw new BadRequestException(path + ": Use a whole number from 0 to " + max + ".");
  }
  return value;
}

/** PUT replaces the complete visible selection. Missing functions must never become declines. */
export function parseRsvp(
  body: unknown,
  visible: string[],
  guest: { maxAdults: number; maxChildren: number } | null,
) {
  const fields = object(body, "body");
  const name = text(fields.name, "name", guestLimits.guestName);
  const wish = optionalText(fields.wish, "wish", guestLimits.notes) ?? "";
  const remaining = new Set(visible);
  if (!remaining.size || !Array.isArray(fields.answers) || fields.answers.length !== remaining.size) {
    throw new BadRequestException("answers: Reply to each function on your invitation. Refresh if it changed.");
  }
  const answers = fields.answers.map((value, i) => {
    const path = "answers[" + i + "]";
    const { functionId, adults, children } = object(value, path);
    if (typeof functionId !== "string" || !uuidPattern.test(functionId) || !remaining.delete(functionId.toLowerCase())) {
      throw new BadRequestException(path + ".functionId: Use each invited function once.");
    }
    return {
      functionId: functionId.toLowerCase(),
      adults: count(adults, path + ".adults", guest?.maxAdults ?? guestLimits.people),
      children: count(children, path + ".children", guest?.maxChildren ?? guestLimits.people),
    };
  });
  return { name, wish, answers };
}
