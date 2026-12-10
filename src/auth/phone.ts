/** Country code assumed for a 10-digit number typed without one. */
const defaultCountryCode = "91";

/**
 * Turns what a person typed ("98765 43210", "+91 98765-43210", "09876543210") into E.164
 * ("+919876543210"), or returns null when it can't be a phone number.
 */
export function normalizePhone(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 32) return null;
  const trimmed = input.trim();
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) return null;

  let digits = trimmed.replace(/\D/g, "");
  if (!trimmed.startsWith("+")) {
    if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
    if (digits.length === 10) digits = defaultCountryCode + digits;
  }
  if (!/^[1-9]\d{7,14}$/.test(digits)) return null;
  // Indian mobile numbers start with 6, 7, 8 or 9.
  if (digits.startsWith("91") && digits.length === 12 && !/^91[6-9]/.test(digits)) return null;
  return "+" + digits;
}

/** "+919876543210" → "+91******3210", for logs. */
export function maskPhone(phone: string) {
  return phone.slice(0, 3) + "*".repeat(Math.max(0, phone.length - 7)) + phone.slice(-4);
}
