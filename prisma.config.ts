import { defineConfig } from "prisma/config";

// The Prisma CLI doesn't read .env by itself; Node can (20.12+).
try {
  process.loadEnvFile(".env");
} catch {
  // No .env file: DATABASE_URL comes from the real environment.
}

const url = process.env.DATABASE_URL ?? "";

/**
 * `prisma migrate dev` replays migrations in a scratch database. The app's login can't create
 * databases, so it uses one made once: `createdb --owner=apnaite_local apnaite_local_shadow`.
 * Defaults to DATABASE_URL with "_shadow" added to the database name.
 */
function shadowUrl() {
  if (process.env.SHADOW_DATABASE_URL) return process.env.SHADOW_DATABASE_URL;
  if (!url) return undefined;
  const shadow = new URL(url);
  shadow.pathname += "_shadow";
  return shadow.href;
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url, shadowDatabaseUrl: shadowUrl() },
});
