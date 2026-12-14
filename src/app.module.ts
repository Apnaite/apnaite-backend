import { Module } from "@nestjs/common";
import { AuthModule } from "./auth/auth.module.js";
import { EventsModule } from "./events/events.module.js";
import { HealthController } from "./health.controller.js";
import { PrismaModule } from "./prisma/prisma.module.js";

@Module({ imports: [PrismaModule, AuthModule, EventsModule], controllers: [HealthController] })
export class AppModule {}
