import { Injectable, Logger, type OnApplicationShutdown } from "@nestjs/common";
import { Pool } from "pg";
import { databaseUrl } from "../config.js";

@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly pool = new Pool({
    connectionString: databaseUrl(),
    max: 10,
    connectionTimeoutMillis: 2000,
    query_timeout: 2000,
  });

  constructor() {
    this.pool.on("error", () => {
      this.logger.warn("An idle PostgreSQL connection closed unexpectedly.");
    });
  }

  query(sql: string, values: unknown[] = []) {
    return this.pool.query(sql, values);
  }

  async onApplicationShutdown() {
    await this.pool.end();
  }
}
