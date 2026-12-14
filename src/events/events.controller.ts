import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { ErrorDto } from "../auth/auth.dto.js";
import { AuthGuard, type AuthContext, CurrentAuth, sessionToken } from "../auth/auth.guard.js";
import { AuthService } from "../auth/auth.service.js";
import { clientIp } from "../client-ip.js";
import { object, parseEventContent } from "./event-input.js";
import {
  CreateEventDto,
  CreateEventResponseDto,
  InvitationViewDto,
  ManagedEventDto,
  MyEventDto,
  ReplaceEventDto,
  TemplateDto,
} from "./events.dto.js";
import { EventsService } from "./events.service.js";
import { findTemplate, templateCatalog } from "./templates.js";
import { isLinkToken } from "./tokens.js";

type ClientRequest = { ip?: string; headers: Record<string, string | string[] | undefined> };

const manageTokenHeader = "x-manage-token";

const manageHeader = ApiHeader({
  name: "X-Manage-Token",
  required: false,
  description: "The manage token from creating the event. Not needed when logged in as its owner.",
});

@ApiTags("events")
@Controller("events")
export class EventsController {
  constructor(
    private readonly events: EventsService,
    private readonly auth: AuthService,
  ) {}

  /** The logged-in user, when the request has a valid session; otherwise null. */
  private async optionalUserId(request: ClientRequest) {
    const token = sessionToken(request.headers);
    return token ? ((await this.auth.authenticate(token))?.user.id ?? null) : null;
  }

  private async editable(id: string, request: ClientRequest) {
    const header = request.headers[manageTokenHeader];
    const manageToken = (Array.isArray(header) ? header[0] : header) ?? null;
    return this.events.findEditable(id, { manageToken, userId: await this.optionalUserId(request) });
  }

  @Post()
  @ApiOperation({
    summary: "Create an invitation",
    description:
      "No login needed. Returns the guest link token and a private manage token (shown once). " +
      "When logged in, the account also becomes the owner.",
  })
  @ApiBody({ type: CreateEventDto })
  @ApiCreatedResponse({ type: CreateEventResponseDto })
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiTooManyRequestsResponse({ description: "Too many invitations from one network in an hour.", type: ErrorDto })
  async create(@Body() body: unknown, @Req() request: ClientRequest) {
    const template = findTemplate(object(body, "body").templateId);
    if (!template) throw new BadRequestException("templateId: Use an id from GET /api/templates.");
    const content = parseEventContent(body, template);
    return this.events.create(template, content, {
      ip: clientIp(request),
      userId: await this.optionalUserId(request),
    });
  }

  @Get("mine")
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth()
  @ApiOperation({ summary: "Invitations the logged-in user owns or edits" })
  @ApiOkResponse({ type: [MyEventDto] })
  @ApiUnauthorizedResponse({ type: ErrorDto })
  mine(@CurrentAuth() { user }: AuthContext) {
    return this.events.mine(user.id);
  }

  @Get(":id")
  @manageHeader
  @ApiOperation({ summary: "Load an invitation for editing" })
  @ApiOkResponse({ type: ManagedEventDto })
  @ApiNotFoundResponse({ description: "Unknown event, or no valid token or ownership.", type: ErrorDto })
  async get(@Param("id") id: string, @Req() request: ClientRequest) {
    return this.events.manageView(await this.editable(id, request));
  }

  @Put(":id")
  @manageHeader
  @ApiOperation({
    summary: "Replace an invitation's content",
    description: "Guests see the change on the same link. The design can't change here.",
  })
  @ApiBody({ type: ReplaceEventDto })
  @ApiOkResponse({ type: ManagedEventDto })
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiNotFoundResponse({ type: ErrorDto })
  @ApiConflictResponse({ description: "Someone saved a newer revision first.", type: ErrorDto })
  async replace(@Param("id") id: string, @Body() body: unknown, @Req() request: ClientRequest) {
    const { revision } = object(body, "body");
    if (!Number.isInteger(revision) || (revision as number) < 1) {
      throw new BadRequestException("revision: Send the revision you loaded.");
    }
    const { event, template } = await this.editable(id, request);
    const content = parseEventContent(body, template);
    await this.events.replace(event.id, revision as number, content);
    return this.events.manageView(await this.editable(id, request));
  }

  @Delete(":id")
  @HttpCode(204)
  @manageHeader
  @ApiOperation({ summary: "Delete an invitation", description: "Its guest links stop working at once." })
  @ApiNoContentResponse()
  @ApiNotFoundResponse({ type: ErrorDto })
  async remove(@Param("id") id: string, @Req() request: ClientRequest) {
    const { event } = await this.editable(id, request);
    await this.events.remove(event.id);
  }
}

@ApiTags("invites")
@Controller("invites")
export class InvitesController {
  constructor(private readonly events: EventsService) {}

  @Get(":token")
  @ApiOperation({
    summary: "What a guest sees",
    description: "Public: anyone with the link. Phone numbers appear only where the host chose to show them.",
  })
  @ApiOkResponse({ type: InvitationViewDto })
  @ApiNotFoundResponse({ description: "Unknown, removed or expired link.", type: ErrorDto })
  view(@Param("token") token: string) {
    if (!isLinkToken(token)) throw new NotFoundException("This invitation doesn't exist or this link can't open it.");
    return this.events.guestView(token);
  }
}

@ApiTags("templates")
@Controller("templates")
export class TemplatesController {
  @Get()
  @ApiOperation({ summary: "Designs an invitation can use" })
  @ApiOkResponse({ type: [TemplateDto] })
  list() {
    return templateCatalog.map(({ id, format, title, occasions, minFunctions, maxFunctions, rules }) => ({
      id,
      format,
      title,
      occasions,
      minFunctions,
      maxFunctions,
      rules,
    }));
  }
}
