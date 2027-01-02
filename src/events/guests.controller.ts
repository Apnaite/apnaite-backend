import { Body, Controller, Delete, Get, Header, HttpCode, Param, Patch, Post, Req } from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from "@nestjs/swagger";
import { ErrorDto } from "../auth/auth.dto.js";
import { EventAccess, invitationNotFound, type ClientRequest } from "./event-access.js";
import { uuidPattern } from "./event-input.js";
import { parseAudience, parseGroup, parseGuest, parseNewGuests } from "./guest-input.js";
import {
  AudienceDto,
  FunctionLinksDto,
  GroupInputDto,
  GuestInputDto,
  GuestListDto,
  LinkTokenDto,
  NewGuestsDto,
  NewGuestsResponseDto,
  SentDto,
} from "./guests.dto.js";
import { GuestsService } from "./guests.service.js";

function id(value: string) {
  if (!uuidPattern.test(value)) invitationNotFound();
  return value.toLowerCase();
}

/**
 * The host's guest list: groups, guests, personal links and who sees which function.
 * Every route needs the manage token (X-Manage-Token) or an owner's login.
 */
@ApiTags("guests")
@ApiHeader({ name: "X-Manage-Token", required: false, description: "Not needed when logged in as the owner." })
@ApiNotFoundResponse({ description: "Unknown event or item, or no valid token or ownership.", type: ErrorDto })
@Controller("events/:eventId")
export class GuestsController {
  constructor(
    private readonly guests: GuestsService,
    private readonly access: EventAccess,
  ) {}

  private editable(eventId: string, request: ClientRequest) {
    return this.access.requireEditable(eventId, request);
  }

  @Get("guests")
  @ApiOperation({ summary: "The guest list, groups, and which functions each link shows" })
  @ApiOkResponse({ type: GuestListDto })
  async list(@Param("eventId") eventId: string, @Req() request: ClientRequest) {
    return this.guests.overview(await this.editable(eventId, request));
  }

  @Post("function-links")
  @HttpCode(200)
  @Header("Cache-Control", "private, no-store")
  @ApiOperation({ summary: "Get or create shareable links for the invitation’s main function combinations" })
  @ApiOkResponse({ type: FunctionLinksDto })
  async functionLinks(@Param("eventId") eventId: string, @Req() request: ClientRequest) {
    return this.guests.functionLinks(await this.editable(eventId, request));
  }

  @Patch("functions/:functionId")
  @HttpCode(204)
  @ApiOperation({ summary: "Choose who sees a function" })
  @ApiBody({ type: AudienceDto })
  @ApiNoContentResponse()
  async audience(
    @Param("eventId") eventId: string,
    @Param("functionId") functionId: string,
    @Body() body: unknown,
    @Req() request: ClientRequest,
  ) {
    const audience = parseAudience(body);
    await this.guests.setAudience(await this.editable(eventId, request), id(functionId), audience);
  }

  @Post("groups")
  @ApiOperation({ summary: "Add a group", description: "The group gets its own link." })
  @ApiBody({ type: GroupInputDto })
  @ApiCreatedResponse({ schema: { properties: { id: { type: "string", format: "uuid" } } } })
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiConflictResponse({ description: "A group with this name exists.", type: ErrorDto })
  async createGroup(@Param("eventId") eventId: string, @Body() body: unknown, @Req() request: ClientRequest) {
    const input = parseGroup(body, false);
    return this.guests.createGroup(await this.editable(eventId, request), input);
  }

  @Patch("groups/:groupId")
  @HttpCode(204)
  @ApiOperation({ summary: "Rename a group or change its functions" })
  @ApiBody({ type: GroupInputDto })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiConflictResponse({ type: ErrorDto })
  async updateGroup(
    @Param("eventId") eventId: string,
    @Param("groupId") groupId: string,
    @Body() body: unknown,
    @Req() request: ClientRequest,
  ) {
    const input = parseGroup(body, true);
    await this.guests.updateGroup(await this.editable(eventId, request), id(groupId), input);
  }

  @Delete("groups/:groupId")
  @HttpCode(204)
  @ApiOperation({ summary: "Delete a group", description: "Its guests stay; its link stops working." })
  @ApiNoContentResponse()
  async deleteGroup(@Param("eventId") eventId: string, @Param("groupId") groupId: string, @Req() request: ClientRequest) {
    await this.guests.deleteGroup(await this.editable(eventId, request), id(groupId));
  }

  @Post("groups/:groupId/new-link")
  @ApiOperation({ summary: "Replace a group's link", description: "The old link stops working." })
  @ApiCreatedResponse({ type: LinkTokenDto })
  async newGroupLink(@Param("eventId") eventId: string, @Param("groupId") groupId: string, @Req() request: ClientRequest) {
    return this.guests.replaceLink(await this.editable(eventId, request), { groupId: id(groupId) });
  }

  @Post("guests")
  @ApiOperation({
    summary: "Add guests",
    description: "Each gets a personal link. Phone numbers already on the list are skipped and reported.",
  })
  @ApiBody({ type: NewGuestsDto })
  @ApiCreatedResponse({ type: NewGuestsResponseDto })
  @ApiBadRequestResponse({ type: ErrorDto })
  async createGuests(@Param("eventId") eventId: string, @Body() body: unknown, @Req() request: ClientRequest) {
    const inputs = parseNewGuests(body);
    return this.guests.createGuests(await this.editable(eventId, request), inputs);
  }

  @Patch("guests/:guestId")
  @HttpCode(204)
  @ApiOperation({ summary: "Change a guest", description: "Only the fields sent change. Lists replace the old ones." })
  @ApiBody({ type: GuestInputDto })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiConflictResponse({ description: "Another guest has this phone number.", type: ErrorDto })
  async updateGuest(
    @Param("eventId") eventId: string,
    @Param("guestId") guestId: string,
    @Body() body: unknown,
    @Req() request: ClientRequest,
  ) {
    const input = parseGuest(body, "body", true);
    await this.guests.updateGuest(await this.editable(eventId, request), id(guestId), input);
  }

  @Delete("guests/:guestId")
  @HttpCode(204)
  @ApiOperation({ summary: "Remove a guest", description: "Their personal link stops working." })
  @ApiNoContentResponse()
  async deleteGuest(@Param("eventId") eventId: string, @Param("guestId") guestId: string, @Req() request: ClientRequest) {
    await this.guests.deleteGuest(await this.editable(eventId, request), id(guestId));
  }

  @Post("guests/:guestId/new-link")
  @ApiOperation({ summary: "Replace a guest's link", description: "For a link forwarded to someone else." })
  @ApiCreatedResponse({ type: LinkTokenDto })
  async newGuestLink(@Param("eventId") eventId: string, @Param("guestId") guestId: string, @Req() request: ClientRequest) {
    return this.guests.replaceLink(await this.editable(eventId, request), { guestId: id(guestId) });
  }

  @Post("guests/:guestId/sent")
  @ApiOperation({ summary: "Record that the host sent the invitation to this guest" })
  @ApiCreatedResponse({ type: SentDto })
  async sent(@Param("eventId") eventId: string, @Param("guestId") guestId: string, @Req() request: ClientRequest) {
    return this.guests.markSent(await this.editable(eventId, request), id(guestId));
  }
}
