import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { EventsController, InvitesController, TemplatesController } from "./events.controller.js";
import { EventsService } from "./events.service.js";
import { TemplateSync } from "./templates.js";

@Module({
  imports: [AuthModule],
  controllers: [EventsController, InvitesController, TemplatesController],
  providers: [EventsService, TemplateSync],
})
export class EventsModule {}
