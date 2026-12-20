import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Put,
  Req,
  Res,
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
import { HttpAdapterHost } from "@nestjs/core";
import { ErrorDto } from "../auth/auth.dto.js";
import { AuthGuard, type AuthContext, CurrentAuth, sessionToken } from "../auth/auth.guard.js";
import { AuthService } from "../auth/auth.service.js";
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

@ApiTags("dashboard")
@Controller("me")
export class DashboardController {
  constructor(
    private readonly dashboard: DashboardService,
    private readonly auth: AuthService,
    private readonly adapterHost: HttpAdapterHost,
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
    return { draft: await this.dashboard.draft(user.id, id) };
  }

  @Put("drafts/:templateId")
  @HttpCode(204)
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth()
  @ApiOperation({
    summary: "Save the user's draft for one design",
    description:
      "Saves editor fields for animated invitations, two-page cards and films. " +
      "Publishing a card or animation removes its draft. Guests never see drafts.",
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
    await this.dashboard.saveDraft(user.id, id, title || null, details as Prisma.InputJsonObject);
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
    await this.dashboard.removeDraft(user.id, id);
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
  @ApiNotFoundResponse({ description: "Unknown or inactive design.", type: ErrorDto })
  async markViewed(@Param("templateId") id: string, @Req() request: ClientRequest) {
    const token = sessionToken(request.headers);
    const session = token ? await this.auth.authenticate(token) : null;
    if (session) await this.dashboard.markViewed(session.user.id, id);
  }

  @Get("shortlist")
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth()
  @ApiOperation({ summary: "Saved active template ids, newest first" })
  @ApiOkResponse({ schema: { type: "array", items: { type: "string", format: "uuid" } } })
  @ApiUnauthorizedResponse({ type: ErrorDto })
  shortlist(@CurrentAuth() { user }: AuthContext) {
    return this.dashboard.shortlist(user.id);
  }

  @Put("shortlist/:templateId")
  @HttpCode(204)
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth()
  @ApiOperation({ summary: "Save a design to the user's shortlist" })
  @ApiNoContentResponse()
  @ApiUnauthorizedResponse({ type: ErrorDto })
  @ApiNotFoundResponse({ description: "Unknown or inactive design.", type: ErrorDto })
  async addToShortlist(@CurrentAuth() { user }: AuthContext, @Param("templateId") id: string) {
    await this.dashboard.addToShortlist(user.id, id);
  }

  @Delete("shortlist/:templateId")
  @HttpCode(204)
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth()
  @ApiOperation({ summary: "Remove a design from the user's shortlist" })
  @ApiNoContentResponse()
  @ApiUnauthorizedResponse({ type: ErrorDto })
  async removeFromShortlist(@CurrentAuth() { user }: AuthContext, @Param("templateId") id: string) {
    await this.dashboard.removeFromShortlist(user.id, id);
  }

  private async sendLikeTotal(response: unknown, id: string) {
    const count = await this.dashboard.totalLikes(id);
    if (count !== undefined) this.adapterHost.httpAdapter.setHeader(response, "X-Template-Likes", String(count));
  }

  @Get("likes")
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth()
  @ApiOperation({ summary: "Liked active template ids, newest first" })
  @ApiOkResponse({ schema: { type: "array", items: { type: "string", format: "uuid" } } })
  @ApiUnauthorizedResponse({ type: ErrorDto })
  likes(@CurrentAuth() { user }: AuthContext) {
    return this.dashboard.likes(user.id);
  }

  @Put("likes/:templateId")
  @HttpCode(204)
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth()
  @ApiOperation({ summary: "Like a design" })
  @ApiNoContentResponse()
  @ApiUnauthorizedResponse({ type: ErrorDto })
  @ApiNotFoundResponse({ description: "Unknown or inactive design.", type: ErrorDto })
  async likeTemplate(
    @CurrentAuth() { user }: AuthContext,
    @Param("templateId") id: string,
    @Res({ passthrough: true }) response: unknown,
  ) {
    await this.dashboard.likeTemplate(user.id, id);
    await this.sendLikeTotal(response, id);
  }

  @Delete("likes/:templateId")
  @HttpCode(204)
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiCookieAuth()
  @ApiOperation({ summary: "Remove a like from a design" })
  @ApiNoContentResponse()
  @ApiUnauthorizedResponse({ type: ErrorDto })
  async unlikeTemplate(
    @CurrentAuth() { user }: AuthContext,
    @Param("templateId") id: string,
    @Res({ passthrough: true }) response: unknown,
  ) {
    await this.dashboard.unlikeTemplate(user.id, id);
    await this.sendLikeTotal(response, id);
  }
}
