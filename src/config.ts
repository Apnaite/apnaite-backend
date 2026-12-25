export function databaseUrl() {
  const value = process.env.DATABASE_URL;
  if (!value) throw new Error("Set DATABASE_URL in backend/.env.");

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL connection URL.");
  }

  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error("DATABASE_URL must use the postgres or postgresql protocol.");
  }

  return value;
}

export function httpConfig() {
  const port = Number(process.env.PORT ?? "3001");
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  const origins = (process.env.FRONTEND_ORIGINS ?? "http://localhost:3000,http://127.0.0.1:3000")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  return { port, origins };
}

const isProduction = process.env.NODE_ENV === "production";

export function authConfig() {
  // "disabled": no way to send codes yet, so sign-in answers 503 while invitations keep working.
  // The default in production until an SMS or WhatsApp provider is set up.
  const delivery = process.env.OTP_DELIVERY || (isProduction ? "disabled" : "console");
  if (delivery !== "console" && delivery !== "disabled") {
    throw new Error('OTP_DELIVERY must be "console" or "disabled". No SMS or WhatsApp provider is set up yet.');
  }
  if (isProduction && delivery === "console") {
    throw new Error(
      "OTP_DELIVERY=console prints login codes in the server log. Use OTP_DELIVERY=disabled in production until an SMS or WhatsApp provider is set up.",
    );
  }

  // Development login: every code is this value, so no SMS is needed. Set DEV_OTP_CODE= (empty)
  // to get random codes, printed in the API log. Only used with OTP_DELIVERY=console.
  const devOtpCode = delivery === "console" ? (process.env.DEV_OTP_CODE ?? "111111") : "";
  if (devOtpCode && !/^\d{6}$/.test(devOtpCode)) {
    throw new Error("DEV_OTP_CODE must be 6 digits, or empty for random codes.");
  }

  // Sign in with Google. Unset: the route answers 503.
  const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim() || null;
  if (googleClientId && !googleClientId.endsWith(".apps.googleusercontent.com")) {
    throw new Error("GOOGLE_CLIENT_ID must end with .apps.googleusercontent.com.");
  }

  const secure = process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === "true" : isProduction;
  return { delivery, cookieSecure: secure, devOtpCode: devOtpCode || null, googleClientId } as const;
}

/** Swagger UI at /api/docs: on by default in development, off in production. */
export function docsEnabled() {
  const value = process.env.SWAGGER;
  return value ? value === "true" : !isProduction;
}
