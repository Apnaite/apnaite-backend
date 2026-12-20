import { Prisma, type Template } from "../generated/prisma/client.js";
import { DesignFormat, TemplateStatus } from "../generated/prisma/enums.js";
import { uuidPattern } from "./event-input.js";

// These are the formats with an editor in the web app. The remaining enum values are reserved.
const formats = [DesignFormat.ANIMATED, DesignFormat.TWO_PAGE, DesignFormat.VIDEO];

export const activeTemplates = {
  status: TemplateStatus.ACTIVE,
  format: { in: formats },
} satisfies Prisma.TemplateWhereInput;

export const likeFields = {
  likeSeed: { select: { baseCount: true } },
  _count: { select: { likedBy: true } },
} satisfies Prisma.TemplateSelect;

export function likeCount(template: Prisma.TemplateGetPayload<{ select: typeof likeFields }>) {
  return (template.likeSeed?.baseCount ?? 0) + template._count.likedBy;
}

/** Accept old editor URLs and saved local drafts, but always store the UUID. */
export function templateIdentity(key: string) {
  return uuidPattern.test(key) ? { id: key } : { slug: key };
}

/**
 * Hold the availability check until the write commits. Editors can save in parallel,
 * while a concurrent change of template status waits for the in-flight writes.
 */
export async function lockActiveTemplate(tx: Prisma.TransactionClient, key: string) {
  const match = uuidPattern.test(key) ? Prisma.sql`id = ${key}::uuid` : Prisma.sql`slug = ${key}`;
  const [template] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM templates WHERE ${match}
      AND status = 'ACTIVE' AND format::text IN (${Prisma.join(formats)})
    FOR SHARE`;
  return template?.id ?? null;
}

/** Convert the catalog's JSON capabilities to the rules checked when saving an invitation. */
export function templateDefinition(template: Template) {
  const { id, slug, title, format, occasions, version, minFunctions, maxFunctions, capabilities } = template;
  const rules = capabilities && typeof capabilities === "object" && !Array.isArray(capabilities)
    ? capabilities
    : {};
  return {
    id,
    slug,
    title,
    format,
    occasions,
    version,
    minFunctions,
    maxFunctions,
    rules: {
      celebrants: typeof rules.celebrants === "number" ? rules.celebrants : 0,
      family: rules.family === true,
      gallery: rules.gallery === true,
    },
  };
}

export type TemplateDefinition = ReturnType<typeof templateDefinition>;
