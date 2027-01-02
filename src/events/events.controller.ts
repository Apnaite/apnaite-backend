import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Put,
  Req,
  Res,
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
import { HttpAdapterHost } from "@nestjs/core";
import { ErrorDto } from "../auth/auth.dto.js";
import { AuthGuard, type AuthContext, CurrentAuth } from "../auth/auth.guard.js";
import { clientIp } from "../client-ip.js";
import { EventAccess, invitationNotFound, type ClientRequest } from "./event-access.js";
import { object, parseEventContent } from "./event-input.js";
import {
  CreateEventDto,
  CreateEventResponseDto,
  InvitationViewDto,
  LinkPreviewDto,
  ManagedEventDto,
  ManageLinkDto,
  MyEventDto,
  ReplaceEventDto,
  TemplateDto,
} from "./events.dto.js";
import { EventsService } from "./events.service.js";
import { isLinkToken } from "./tokens.js";


const manageHeader = ApiHeader({
  name: "X-Manage-Token",
  required: false,
  description: "The manage token from creating the event. Not needed when logged in as its owner.",
});

function contentRevision(value: unknown) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 2_147_483_647) {
    throw new BadRequestException("revision: Send the revision you loaded.");
  }
  return value;
}

@ApiTags("events")
@Controller("events")
export class EventsController {
  constructor(
    private readonly events: EventsService,
    private readonly access: EventAccess,
  ) {}

  private async editable(id: string, request: ClientRequest) {
    return this.events.findEditable(id, await this.access.credentials(request));
  }

  @Post()
  @Header("Cache-Control", "private, no-store")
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
    const { templateId } = object(body, "body");
    if (typeof templateId !== "string" || !templateId) {
      throw new BadRequestException("templateId: Use an id from GET /api/templates.");
    }
    return this.events.create(templateId, body, {
      ip: clientIp(request),
      userId: (await this.access.credentials(request)).userId,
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

  @Post(":id/manage-link")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth()
  @ApiOperation({
    summary: "Replace the invitation's private edit link",
    description: "Only the owner session may do this. The previous edit key stops working. Guest links and RSVPs stay unchanged.",
  })
  @ApiOkResponse({ type: ManageLinkDto })
  @ApiUnauthorizedResponse({ type: ErrorDto })
  @ApiNotFoundResponse({ description: "Unknown event or session does not own it.", type: ErrorDto })
  rotateManageLink(@Param("id") id: string, @CurrentAuth() { user }: AuthContext) {
    return this.events.rotateManageLink(id, user.id);
  }

  @Put(":id/link-preview")
  @Header("Cache-Control", "private, no-store")
  @manageHeader
  @ApiOperation({ summary: "Change only the link preview privacy of an animated invitation" })
  @ApiBody({ type: LinkPreviewDto })
  @ApiOkResponse({ type: LinkPreviewDto })
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiNotFoundResponse({ type: ErrorDto })
  @ApiConflictResponse({ description: "Someone saved a newer revision first.", type: ErrorDto })
  async linkPreview(@Param("id") id: string, @Body() body: unknown, @Req() request: ClientRequest) {
    const { revision, showPreviewDetails } = object(body, "body");
    if (typeof showPreviewDetails !== "boolean") {
      throw new BadRequestException("showPreviewDetails: Send true or false.");
    }
    const eventId = await this.access.requireEditable(id, request);
    return this.events.updateLinkPreview(eventId, contentRevision(revision), showPreviewDetails);
  }

  @Get(":id")
  @Header("Cache-Control", "private, no-store")
  @manageHeader
  @ApiOperation({ summary: "Load an invitation for editing" })
  @ApiOkResponse({ type: ManagedEventDto })
  @ApiNotFoundResponse({ description: "Unknown event, or no valid token or ownership.", type: ErrorDto })
  async get(@Param("id") id: string, @Req() request: ClientRequest) {
    return this.events.manageView(await this.editable(id, request));
  }

  @Put(":id")
  @Header("Cache-Control", "private, no-store")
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
    const revision = contentRevision(object(body, "body").revision);
    const { event, template } = await this.editable(id, request);
    const content = parseEventContent(body, template);
    await this.events.replace(event.id, revision, content);
    return this.events.manageView(await this.editable(id, request));
  }

  @Delete(":id")
  @HttpCode(204)
  @manageHeader
  @ApiOperation({
    summary: "Delete an invitation",
    description: "Marks it DELETED (the row stays in the database). Its links stop working at once.",
  })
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
    if (!isLinkToken(token)) invitationNotFound();
    return this.events.guestView(token);
  }

  @Post(":token/opened")
  @HttpCode(204)
  @ApiOperation({
    summary: "The guest page reports that the link was opened",
    description: "Sent by the page after it loads in a browser, so link-preview bots don't count.",
  })
  @ApiNoContentResponse()
  async opened(@Param("token") token: string) {
    if (isLinkToken(token)) await this.events.markOpened(token);
  }
}

@ApiTags("templates")
@Controller("templates")
export class TemplatesController {
  constructor(
    private readonly events: EventsService,
    private readonly adapterHost: HttpAdapterHost,
  ) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @ApiOperation({ summary: "Active animated, two-page and video designs" })
  @ApiOkResponse({
    type: [TemplateDto],
    headers: { "X-Total-Count": { description: "Number of active designs", schema: { type: "integer" } } },
  })
  async list(@Res({ passthrough: true }) response: unknown) {
    const rows = await this.events.templates();
    this.adapterHost.httpAdapter.setHeader(response, "X-Total-Count", String(rows.length));
    return rows;
  }
}
