import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { EventsController, InvitesController, TemplatesController } from "./events.controller.js";
import { EventAccess } from "./event-access.js";
import { EventsService } from "./events.service.js";
import { GuestsController } from "./guests.controller.js";
import { GuestsService } from "./guests.service.js";
import { TemplateSync } from "./templates.js";

@Module({
  imports: [AuthModule],
  controllers: [EventsController, InvitesController, TemplatesController, GuestsController],
  providers: [EventsService, GuestsService, EventAccess, TemplateSync],
})
export class EventsModule {}
