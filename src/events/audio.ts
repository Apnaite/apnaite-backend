import { BadRequestException } from "@nestjs/common";
import { Prisma, type AudioTrack } from "../generated/prisma/client.js";

/** The same choices are offered in the catalogue and when editing an existing invitation. */
export const availableAudio = {
  where: {
    isActive: true,
    audio: { isActive: true },
    OR: [{ isVisible: true }, { isDefault: true }],
  },
  orderBy: [{ sortOrder: "asc" }, { audio: { slug: "asc" } }],
  include: { audio: true },
} satisfies Prisma.TemplateAudioFindManyArgs;

export function audioDetails({ audio, isDefault, isVisible }: {
  audio: AudioTrack;
  isDefault: boolean;
  isVisible: boolean;
}) {
  const { id, slug, title, audioUrl, durationSeconds } = audio;
  return { id, slug, title, url: audioUrl, durationSeconds, isDefault, isVisible };
}

/** A published track survives removal from a template or retirement of the track itself. */
export async function savedAudio(db: Prisma.TransactionClient, templateId: string, slug?: string) {
  if (!slug || slug === "none") return [];
  const audio = await db.audioTrack.findUnique({
    where: { slug },
    include: { templates: { where: { templateId, isActive: true } } },
  });
  if (!audio) return [];
  const assignment = audio.isActive && audio.templates[0];
  return [audioDetails({
    audio,
    isDefault: !!assignment && assignment.isDefault,
    isVisible: !!assignment && assignment.isVisible,
  })];
}

/** Pin a specific slug. Old clients may omit the music field when editing other details. */
export async function resolveMusic(
  tx: Prisma.TransactionClient,
  templateId: string,
  requested?: string,
  previous?: string,
) {
  if (requested === undefined && previous) return previous;
  if (requested === "none" || (requested && requested === previous)) return requested;

  // Hold both rows until publication commits, just as lockActiveTemplate holds the template.
  const choice = requested === undefined ? Prisma.sql`ta.is_default` : Prisma.sql`a.slug = ${requested}`;
  const [track] = await tx.$queryRaw<{ slug: string }[]>`
    SELECT a.slug FROM template_audio ta JOIN audio_tracks a ON a.id = ta.audio_id
    WHERE ta.template_id = ${templateId}::uuid AND ta.is_active AND a.is_active
      AND (ta.is_visible OR ta.is_default) AND ${choice}
    FOR SHARE`;
  if (track) return track.slug;
  if (requested === undefined) return "none";
  throw new BadRequestException("customization.music: Choose an available track for this design or no music.");
}
