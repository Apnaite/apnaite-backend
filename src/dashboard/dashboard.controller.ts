import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Put,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { ErrorDto } from "../auth/auth.dto.js";
import { AuthGuard, type AuthContext, CurrentAuth, sessionToken } from "../auth/auth.guard.js";
import { AuthService } from "../auth/auth.service.js";
import { findTemplate } from "../events/templates.js";
import type { Prisma } from "../generated/prisma/client.js";
import {
  draftLimits,
  DraftResponseDto,
  DraftSummaryDto,
  SaveDraftDto,
  ViewedDesignDto,
} from "./dashboard.dto.js";
import { DashboardService } from "./dashboard.service.js";

type ClientRequest = { headers: Record<string, string | string[] | undefined> };

function templateId(id: string) {
  const template = findTemplate(id);
  if (!template) throw new NotFoundException("Unknown design. Use an id from GET /api/templates.");
  return template.id;
}

@ApiTags("dashboard")
@Controller("me")
export class DashboardController {
  constructor(
    private readonly dashboard: DashboardService,
    private readonly auth: AuthService,
  ) {}

  @Get("drafts")
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth()
  @ApiOperation({ summary: "Invitations the user started but has not published" })
  @ApiOkResponse({ type: [DraftSummaryDto] })
  @ApiUnauthorizedResponse({ type: ErrorDto })
  drafts(@CurrentAuth() { user }: AuthContext) {
    return this.dashboard.drafts(user.id);
  }

  @Get("drafts/:templateId")
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth()
  @ApiOperation({ summary: "The user's draft for one design" })
  @ApiOkResponse({ type: DraftResponseDto })
  @ApiUnauthorizedResponse({ type: ErrorDto })
  @ApiNotFoundResponse({ description: "Unknown design.", type: ErrorDto })
  async draft(@CurrentAuth() { user }: AuthContext, @Param("templateId") id: string) {
    return { draft: await this.dashboard.draft(user.id, templateId(id)) };
  }

  @Put("drafts/:templateId")
  @HttpCode(204)
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth()
  @ApiOperation({
    summary: "Save the user's draft for one design",
    description:
      "The editor saves as the host types. Guests never see a draft; publishing an invitation " +
      "with this design (POST /api/events) removes it.",
  })
  @ApiBody({ type: SaveDraftDto })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ type: ErrorDto })
  @ApiUnauthorizedResponse({ type: ErrorDto })
  @ApiNotFoundResponse({ description: "Unknown design.", type: ErrorDto })
  async saveDraft(
    @CurrentAuth() { user }: AuthContext,
    @Param("templateId") id: string,
    @Body() body: unknown,
  ) {
    const template = templateId(id);
    const input = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
    const { details } = input;
    if (!details || typeof details !== "object" || Array.isArray(details)) {
      throw new BadRequestException("details: Send the editor's fields as an object.");
    }
    if (JSON.stringify(details).length > draftLimits.details) {
      throw new BadRequestException("details: Too long to save as a draft.");
    }
    if (input.title !== undefined && input.title !== null && typeof input.title !== "string") {
      throw new BadRequestException("title: Send text.");
    }
    const title = (input.title ?? "").trim().replace(/\s+/g, " ").slice(0, draftLimits.title);
    await this.dashboard.saveDraft(user.id, template, title || null, details as Prisma.InputJsonObject);
  }

  @Delete("drafts/:templateId")
  @HttpCode(204)
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth()
  @ApiOperation({ summary: "Discard the user's draft for one design" })
  @ApiNoContentResponse()
  @ApiUnauthorizedResponse({ type: ErrorDto })
  @ApiNotFoundResponse({ description: "Unknown design.", type: ErrorDto })
  async removeDraft(@CurrentAuth() { user }: AuthContext, @Param("templateId") id: string) {
    await this.dashboard.removeDraft(user.id, templateId(id));
  }

  @Get("viewed")
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth()
  @ApiOperation({ summary: "Designs the user opened, the latest first" })
  @ApiOkResponse({ type: [ViewedDesignDto] })
  @ApiUnauthorizedResponse({ type: ErrorDto })
  viewed(@CurrentAuth() { user }: AuthContext) {
    return this.dashboard.viewed(user.id);
  }

  @Put("viewed/:templateId")
  @HttpCode(204)
  @ApiOperation({
    summary: "The design's page reports that it was opened",
    description:
      "Sent by sample and editor pages. Remembered only when logged in; otherwise nothing " +
      "happens and the answer is still 204, so pages need not check the session first.",
  })
  @ApiNoContentResponse()
  async markViewed(@Param("templateId") id: string, @Req() request: ClientRequest) {
    const template = findTemplate(id);
    const token = sessionToken(request.headers);
    const session = template && token ? await this.auth.authenticate(token) : null;
    if (template && session) await this.dashboard.markViewed(session.user.id, template.id);
  }
}
