import { Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import { DesignFormat, EventType, TemplateStatus } from "../generated/prisma/enums.js";
import { PrismaService } from "../prisma/prisma.service.js";

/** What a template needs from an event. Checked when an invitation is saved. */
export interface TemplateRules {
  /** Exact number of CELEBRANT people the design shows (the couple), or 0. */
  celebrants: number;
  /** The design shows a family message: story.family. */
  family: boolean;
  /** The design links to a photo album: customization.galleryUrl. */
  gallery: boolean;
}

export interface TemplateDefinition {
  id: string;
  format: DesignFormat;
  title: string;
  occasions: EventType[];
  /** Raise when a change would alter invitations already sent; designs pin the version. */
  version: number;
  minFunctions: number;
  maxFunctions: number | null;
  rules: TemplateRules;
}

const animated = (id: string, title: string): TemplateDefinition => ({
  id,
  format: DesignFormat.ANIMATED,
  title,
  occasions: [EventType.WEDDING],
  version: 1,
  minFunctions: 1,
  maxFunctions: 6,
  rules: { celebrants: 2, family: true, gallery: true },
});

const card = (id: string, title: string, occasion: EventType): TemplateDefinition => ({
  id,
  format: DesignFormat.TWO_PAGE,
  title,
  occasions: [occasion],
  version: 1,
  minFunctions: 1,
  maxFunctions: 1,
  rules: { celebrants: 0, family: false, gallery: false },
});

/**
 * Every design the web app can render. Ids match the web app's design ids
 * (apnaite-web/src/features/invitations). Adding a design: add it here and in the web app.
 */
export const templateCatalog: readonly TemplateDefinition[] = [
  animated("bloom-and-brass", "Bloom & Brass"),
  animated("rambagh-palace", "Rambagh Palace"),
  animated("rosewater-folio", "Rosewater Folio"),
  animated("sheesh-mahal", "Sheesh Mahal"),
  animated("shubh-vivah", "Shubh Vivah"),
  animated("lotus-dawn", "Lotus Dawn"),
  animated("jashn-noir", "Jashn"),
  animated("mor-bagh", "Mor Bagh"),
  animated("mogra-tide", "Mogra Tide"),
  animated("shikara-lake", "Shikara"),
  animated("palace-express", "Palace Express"),
  animated("cedar-snow", "Cedar & Snow"),
  animated("fort-of-stars", "Fort of Stars"),
  animated("devalaya-temple", "Devalaya"),
  animated("gulmohar-house", "Gulmohar House"),
  animated("kesar-baraat", "Kesar Baraat"),
  animated("blue-hour", "Blue Hour"),
  animated("gulab-silk", "Gulab Silk"),
  animated("deep-ganga", "Deep Ganga"),
  animated("pink-city-post", "Pink City Post"),
  animated("konkan-tide", "Konkan Tide"),
  animated("nilgiri-mist", "Nilgiri Mist"),
  animated("malabar-gold", "Malabar Gold"),
  animated("vinyl-vows", "Vinyl Vows"),
  animated("rang-rez", "Rangrez"),
  animated("champaa-temple", "Champaa"),
  animated("chand-bagh", "Chand Bagh"),
  card("ivory-marigold", "Ivory Marigold", EventType.WEDDING),
  card("indigo-heirloom", "Indigo Heirloom", EventType.WEDDING),
  card("champagne-evening", "Champagne Evening", EventType.RECEPTION),
  card("berry-birthday", "Berry Birthday", EventType.BIRTHDAY),
  card("olive-terracotta", "Olive & Terracotta", EventType.HOUSEWARMING),
  // Cards for a single wedding function: the function is named after it (Mehendi, Sangeet, Haldi).
  card("parrot-garden", "Parrot Garden", EventType.WEDDING),
  card("moonlit-lake", "Moonlit Lake", EventType.WEDDING),
  card("saffron-sun", "Saffron Sun", EventType.WEDDING),
];

const byId = new Map(templateCatalog.map((template) => [template.id, template]));

export function findTemplate(id: unknown) {
  return typeof id === "string" ? (byId.get(id) ?? null) : null;
}

/** Copies the catalog into the templates table when the API starts. */
@Injectable()
export class TemplateSync implements OnModuleInit {
  private readonly logger = new Logger(TemplateSync.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    const ids = templateCatalog.map(({ id }) => id);
    await this.prisma.$transaction([
      ...templateCatalog.map(({ rules, ...template }) => {
        const data = { ...template, capabilities: { ...rules }, status: TemplateStatus.ACTIVE };
        return this.prisma.template.upsert({ where: { id: template.id }, create: data, update: data });
      }),
      // Templates removed from the catalog stay readable for existing invitations.
      this.prisma.template.updateMany({
        where: { id: { notIn: ids }, status: TemplateStatus.ACTIVE },
        data: { status: TemplateStatus.HIDDEN },
      }),
    ]);
    this.logger.log(`${ids.length} invitation templates ready`);
  }
}
