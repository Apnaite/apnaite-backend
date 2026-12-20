BEGIN;

-- CreateTable
CREATE TABLE "audio_tracks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "audio_url" TEXT NOT NULL,
    "duration_seconds" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "audio_tracks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "audio_tracks_slug_check" CHECK (
        "slug" <> 'none' AND char_length("slug") <= 96 AND "slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    ),
    CONSTRAINT "audio_tracks_title_check" CHECK (btrim("title") <> ''),
    CONSTRAINT "audio_tracks_duration_check" CHECK ("duration_seconds" > 0),
    CONSTRAINT "audio_tracks_url_check" CHECK (
        "audio_url" ~ '^/(music|films)/[a-z0-9]+(-[a-z0-9]+)*[.](mp3|m4a)$'
    )
);

-- CreateTable
CREATE TABLE "template_audio" (
    "template_id" UUID NOT NULL,
    "audio_id" UUID NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_visible" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "template_audio_pkey" PRIMARY KEY ("template_id","audio_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "audio_tracks_slug_key" ON "audio_tracks"("slug");

-- CreateIndex
CREATE INDEX "template_audio_audio_idx" ON "template_audio"("audio_id");

-- CreateIndex
CREATE UNIQUE INDEX "template_audio_active_default_key" ON "template_audio"("template_id") WHERE (is_active AND is_default);

-- AddForeignKey
ALTER TABLE "template_audio" ADD CONSTRAINT "template_audio_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "templates"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "template_audio" ADD CONSTRAINT "template_audio_audio_id_fkey" FOREIGN KEY ("audio_id") REFERENCES "audio_tracks"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;


-- Pin the pre-catalogue sound for existing links. Previously the web player
-- supplied the default for animations, while two-page cards were always silent.
-- Keep explicit selections (including 'none') and all unrelated options intact.
UPDATE "designs" d
SET "customization" = d."customization" || jsonb_build_object('music', CASE
    WHEN t."format" = 'TWO_PAGE' THEN 'none'
    WHEN t."slug" IN (
        'bloom-and-brass', 'rosewater-folio', 'mor-bagh', 'gulab-silk', 'kesar-baraat',
        'shubh-vivah', 'pink-city-post', 'rang-rez', 'rangoli-aangan', 'patang-sky', 'lotus-dawn'
    ) THEN 'mogra'
    WHEN t."slug" IN ('blue-hour', 'cedar-snow', 'nilgiri-mist', 'shikara-lake') THEN 'baarish'
    WHEN t."slug" IN ('mogra-tide', 'konkan-tide', 'malabar-gold') THEN 'kinara'
    WHEN t."slug" IN (
        'lakshmi-ashirwad', 'kedar-yatra', 'vrindavan-jhula', 'khatu-shyam',
        'ram-mandir', 'devalaya-temple', 'champaa-temple', 'deep-ganga'
    ) THEN 'prabhat'
    ELSE 'chandni'
END)
FROM "templates" t
WHERE d."template_id" = t."id" AND t."format" IN ('ANIMATED', 'TWO_PAGE')
  AND d."customization"->>'music' IS NULL;

COMMIT;
