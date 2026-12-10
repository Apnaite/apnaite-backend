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
        { connectionString: databaseUrl(), max: 10, connectionTimeoutMillis: 2000, query_timeout: 5000 },
        { onPoolError: () => logger.warn("An idle PostgreSQL connection closed unexpectedly.") },
      ),
    });
  }

  async onApplicationShutdown() {
    await this.$disconnect();
  }
}
