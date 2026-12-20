import { Injectable, NotFoundException } from "@nestjs/common";
import { activeTemplates, likeCount, likeFields, lockActiveTemplate, templateIdentity } from "../events/templates.js";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../prisma/prisma.service.js";

const viewedLimit = 24;
const templateInfo = { select: { slug: true, title: true } } as const;

function withTemplate<T extends { template: { slug: string; title: string } }>({ template, ...fields }: T) {
  return { ...fields, templateSlug: template.slug, templateTitle: template.title };
}

function unknownTemplate(): never {
  throw new NotFoundException("Unknown design. Use an id from GET /api/templates.");
}

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  private async writeForTemplate(
    key: string,
    write: (tx: Prisma.TransactionClient, templateId: string) => Promise<unknown>,
  ) {
    await this.prisma.$transaction(async (tx) => {
      const templateId = await lockActiveTemplate(tx, key);
      if (!templateId) unknownTemplate();
      await write(tx, templateId);
    });
  }

  /** Drafts, the one changed last first. Without their details. */
  async drafts(userId: string) {
    const drafts = await this.prisma.draft.findMany({
      where: { userId, template: activeTemplates },
      orderBy: { updatedAt: "desc" },
      select: { templateId: true, template: templateInfo, title: true, updatedAt: true },
    });
    return drafts.map(withTemplate);
  }

  /** An active design without a draft is a normal editor visit. */
  async draft(userId: string, key: string) {
    const template = await this.prisma.template.findUnique({
      where: { ...templateIdentity(key), ...activeTemplates },
      select: {
        id: true,
        slug: true,
        title: true,
        drafts: { where: { userId }, select: { title: true, details: true, updatedAt: true } },
      },
    });
    if (!template) unknownTemplate();
    const [draft] = template.drafts;
    return draft ? withTemplate({ ...draft, templateId: template.id, template }) : null;
  }

  saveDraft(userId: string, key: string, title: string | null, details: Prisma.InputJsonObject) {
    return this.writeForTemplate(key, (tx, templateId) =>
      tx.draft.upsert({
        where: { userId_templateId: { userId, templateId } },
        create: { userId, templateId, title, details },
        update: { title, details },
      }),
    );
  }

  async removeDraft(userId: string, key: string) {
    const template = await this.prisma.template.findUnique({
      where: templateIdentity(key),
      select: { id: true },
    });
    if (!template) unknownTemplate();
    await this.prisma.draft.deleteMany({ where: { userId, templateId: template.id } });
  }

  /** Designs the user opened, the latest first. */
  async viewed(userId: string) {
    const views = await this.prisma.templateView.findMany({
      where: { userId, template: activeTemplates },
      orderBy: { viewedAt: "desc" },
      take: viewedLimit,
      select: { templateId: true, template: templateInfo, viewedAt: true },
    });
    return views.map(withTemplate);
  }

  markViewed(userId: string, key: string) {
    const viewedAt = new Date();
    return this.writeForTemplate(key, (tx, templateId) =>
      tx.templateView.upsert({
        where: { userId_templateId: { userId, templateId } },
        create: { userId, templateId, viewedAt },
        update: { viewedAt },
      }),
    );
  }

  async shortlist(userId: string) {
    const rows = await this.prisma.userTemplateShortlist.findMany({
      where: { userId, template: activeTemplates },
      orderBy: [{ createdAt: "desc" }, { templateId: "asc" }],
      select: { templateId: true },
    });
    return rows.map(({ templateId }) => templateId);
  }

  addToShortlist(userId: string, key: string) {
    return this.writeForTemplate(key, (tx, templateId) =>
      tx.userTemplateShortlist.createMany({ data: [{ userId, templateId }], skipDuplicates: true }),
    );
  }

  /** Clearing a saved template stays idempotent even after it leaves the catalog. */
  async removeFromShortlist(userId: string, key: string) {
    await this.prisma.userTemplateShortlist.deleteMany({ where: { userId, template: templateIdentity(key) } });
  }

  async likes(userId: string) {
    const rows = await this.prisma.userTemplateLike.findMany({
      where: { userId, template: activeTemplates },
      orderBy: [{ createdAt: "desc" }, { templateId: "asc" }],
      select: { templateId: true },
    });
    return rows.map(({ templateId }) => templateId);
  }

  async totalLikes(key: string) {
    const template = await this.prisma.template.findUnique({
      where: { ...templateIdentity(key), ...activeTemplates },
      select: likeFields,
    });
    return template ? likeCount(template) : undefined;
  }

  likeTemplate(userId: string, key: string) {
    return this.writeForTemplate(key, (tx, templateId) =>
      tx.userTemplateLike.createMany({ data: [{ userId, templateId }], skipDuplicates: true }),
    );
  }

  async unlikeTemplate(userId: string, key: string) {
    await this.prisma.userTemplateLike.deleteMany({ where: { userId, template: templateIdentity(key) } });
  }
}
