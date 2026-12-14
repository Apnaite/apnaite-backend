import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

// 32 letters and digits, without 0/o and 1/l, so a link read aloud or retyped still works.
// Never a hyphen: guest links share /i/<…> with design ids, which all contain one.
const linkAlphabet = "abcdefghijkmnpqrstuvwxyz23456789";
const linkTokenLength = 12; // 60 bits

export function newLinkToken() {
  // 256 is a multiple of 32, so masking each byte picks every character equally often.
  return Array.from(randomBytes(linkTokenLength), (byte) => linkAlphabet[byte & 31]).join("");
}

export function isLinkToken(value: string) {
  return new RegExp(`^[${linkAlphabet}]{${linkTokenLength}}$`).test(value);
}

/** The private token that lets a host without an account edit their invitation. */
export function newManageToken() {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest();
}

export function tokenMatches(token: string, hash: Uint8Array) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return false;
  const actual = hashToken(token);
  return actual.length === hash.length && timingSafeEqual(actual, hash);
}
