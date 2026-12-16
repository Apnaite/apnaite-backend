import { Injectable, Logger, type OnApplicationShutdown } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { databaseUrl } from "../config.js";
import { PrismaClient } from "../generated/prisma/client.js";

/** The Prisma client, injectable anywhere: `constructor(private readonly prisma: PrismaService)`. */
@Injectable()
export class PrismaService extends PrismaClient implements OnApplicationShutdown {
  constructor() {
    const logger = new Logger(PrismaService.name);
    super({
      adapter: new PrismaPg(
        {
          connectionString: databaseUrl(),
          // Serverless instances are many and short-lived: each keeps few connections, and a
          // pooled database URL (Neon's "-pooler" host) shares them.
          max: process.env.VERCEL ? 3 : 10,
          // A free Neon database sleeps when idle and takes a moment to wake.
          connectionTimeoutMillis: process.env.VERCEL ? 10000 : 2000,
          query_timeout: 5000,
        },
        { onPoolError: () => logger.warn("An idle PostgreSQL connection closed unexpectedly.") },
      ),
    });
  }

  async onApplicationShutdown() {
    await this.$disconnect();
  }
}
