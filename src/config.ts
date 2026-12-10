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
  const delivery = process.env.OTP_DELIVERY ?? (isProduction ? "" : "console");
  if (delivery !== "console") {
    throw new Error('OTP_DELIVERY must be "console". No SMS or WhatsApp provider is set up yet.');
  }
  if (isProduction) {
    throw new Error(
      "OTP_DELIVERY=console prints login codes in the server log. Set up an SMS or WhatsApp provider before running in production.",
    );
  }

  const secure = process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === "true" : isProduction;
  return { delivery, cookieSecure: secure } as const;
}

/** Swagger UI at /api/docs: on by default in development, off in production. */
export function docsEnabled() {
  const value = process.env.SWAGGER;
  return value ? value === "true" : !isProduction;
}
