import { Injectable } from "@nestjs/common";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";

/** Designs a dashboard lists as recently viewed. */
const viewedLimit = 24;

/** What a signed-in host started (drafts) and looked at (viewed designs). */
@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  /** Drafts, the one changed last first. Without their details. */
  drafts(userId: string) {
    return this.prisma.draft.findMany({
      where: { userId },
      orderBy: { updatedAt: "desc" },
      select: { templateId: true, title: true, updatedAt: true },
    });
  }

  /** The draft for one design, or null. Editors ask on every visit, so "none" is not an error. */
  draft(userId: string, templateId: string) {
    return this.prisma.draft.findUnique({
      where: { userId_templateId: { userId, templateId } },
      select: { templateId: true, title: true, details: true, updatedAt: true },
    });
  }

  async saveDraft(
    userId: string,
    templateId: string,
    title: string | null,
    details: Prisma.InputJsonObject,
  ) {
    await this.prisma.draft.upsert({
      where: { userId_templateId: { userId, templateId } },
      create: { userId, templateId, title, details },
      update: { title, details },
    });
  }

  async removeDraft(userId: string, templateId: string) {
    await this.prisma.draft.deleteMany({ where: { userId, templateId } });
  }

  /** Designs the user opened, the latest first. */
  viewed(userId: string) {
    return this.prisma.templateView.findMany({
      where: { userId },
      orderBy: { viewedAt: "desc" },
      take: viewedLimit,
      select: { templateId: true, viewedAt: true },
    });
  }

  async markViewed(userId: string, templateId: string) {
    const viewedAt = new Date();
    await this.prisma.templateView.upsert({
      where: { userId_templateId: { userId, templateId } },
      create: { userId, templateId, viewedAt },
      update: { viewedAt },
    });
  }
}
