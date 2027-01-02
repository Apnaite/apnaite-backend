import { Body, Controller, Get, Header, Headers, Param, Put, Req, Res } from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiHeader,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from "@nestjs/swagger";
import { ErrorDto } from "../auth/auth.dto.js";
import { EventAccess, type ClientRequest } from "./event-access.js";
import { RsvpDashboardDto, RsvpInputDto, RsvpReplyDto } from "./rsvps.dto.js";
import { RsvpsService } from "./rsvps.service.js";

const browserKey = {
  name: "X-RSVP-Key",
  required: false,
  description: "Private, random UUID v4 per browser and shared invitation. Required to save on GROUP, SELECTION and OPEN links.",
};

@ApiTags("rsvps")
@ApiNotFoundResponse({ description: "Unknown, inaccessible or inactive invitation.", type: ErrorDto })
@Controller()
export class RsvpsController {
  constructor(
    private readonly rsvps: RsvpsService,
    private readonly access: EventAccess,
    private readonly adapter: HttpAdapterHost,
  ) {}

  @Get("invites/:token/rsvp")
  @Header("Cache-Control", "private, no-store")
  @ApiOperation({ summary: "Look up this household's reply" })
  @ApiHeader(browserKey)
  @ApiOkResponse({ type: RsvpReplyDto })
  @ApiNoContentResponse({ description: "No reply for this household and its current functions." })
  @ApiBadRequestResponse({ type: ErrorDto })
  async get(
    @Param("token") token: string,
    @Headers("x-rsvp-key") key: string | undefined,
    @Res({ passthrough: true }) response: unknown,
  ) {
    const reply = await this.rsvps.get(token, key);
    if (reply) return reply;
    this.adapter.httpAdapter.status(response, 204);
  }

  @Put("invites/:token/rsvp")
  @Header("Cache-Control", "private, no-store")
  @ApiOperation({ summary: "Submit or replace this household's attendance and wish" })
  @ApiHeader(browserKey)
  @ApiBody({ type: RsvpInputDto })
  @ApiOkResponse({ type: RsvpReplyDto })
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiConflictResponse({ type: ErrorDto })
  @ApiTooManyRequestsResponse({ type: ErrorDto })
  save(
    @Param("token") token: string,
    @Headers("x-rsvp-key") key: string | undefined,
    @Body() body: unknown,
  ) {
    return this.rsvps.save(token, key, body);
  }

  @Get("events/:eventId/rsvps")
  @Header("Cache-Control", "private, no-store")
  @ApiOperation({ summary: "See the host's guest list, pending responses and replies" })
  @ApiHeader({ name: "X-Manage-Token", required: false, description: "Optional for signed-in owners and editors." })
  @ApiOkResponse({ type: RsvpDashboardDto })
  async dashboard(@Param("eventId") eventId: string, @Req() request: ClientRequest) {
    return this.rsvps.dashboard(await this.access.requireEditable(eventId, request));
  }
}
