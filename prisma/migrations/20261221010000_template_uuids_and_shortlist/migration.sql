-- Upgrade the existing catalog in place. Keep the old ids as stable web slugs.
-- The locks cover the backfill and constraint swap so no concurrent write can be lost.
BEGIN;
LOCK TABLE "templates", "designs", "drafts", "template_views" IN ACCESS EXCLUSIVE MODE;
ALTER TYPE "TemplateStatus" ADD VALUE 'DRAFT';
ALTER TABLE "templates" RENAME COLUMN "id" TO "slug";
ALTER TABLE "templates" ADD COLUMN "id" UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX "templates_slug_key" ON "templates" ("slug");

ALTER TABLE "designs" ADD COLUMN "template_uuid" UUID;
ALTER TABLE "drafts" ADD COLUMN "template_uuid" UUID;
ALTER TABLE "template_views" ADD COLUMN "template_uuid" UUID;

UPDATE "designs" d SET "template_uuid" = t."id" FROM "templates" t WHERE d."template_id" = t."slug";
UPDATE "drafts" d SET "template_uuid" = t."id" FROM "templates" t WHERE d."template_id" = t."slug";
UPDATE "template_views" v SET "template_uuid" = t."id" FROM "templates" t WHERE v."template_id" = t."slug";

-- Abort on an unmapped reference before removing any old column.
ALTER TABLE "designs" ALTER COLUMN "template_uuid" SET NOT NULL;
ALTER TABLE "drafts" ALTER COLUMN "template_uuid" SET NOT NULL;
ALTER TABLE "template_views" ALTER COLUMN "template_uuid" SET NOT NULL;

-- Dropping each text column also removes its dependent FK, unique index or composite PK.
ALTER TABLE "designs" DROP COLUMN "template_id";
ALTER TABLE "drafts" DROP COLUMN "template_id";
ALTER TABLE "template_views" DROP COLUMN "template_id";
ALTER TABLE "designs" RENAME COLUMN "template_uuid" TO "template_id";
ALTER TABLE "drafts" RENAME COLUMN "template_uuid" TO "template_id";
ALTER TABLE "template_views" RENAME COLUMN "template_uuid" TO "template_id";

ALTER TABLE "templates" DROP CONSTRAINT "templates_pkey";
ALTER TABLE "templates" ADD CONSTRAINT "templates_pkey" PRIMARY KEY ("id");
CREATE UNIQUE INDEX "drafts_user_template_key" ON "drafts" ("user_id", "template_id");
ALTER TABLE "template_views" ADD CONSTRAINT "template_views_pkey" PRIMARY KEY ("user_id", "template_id");
ALTER TABLE "designs" ADD CONSTRAINT "designs_template_id_fkey"
    FOREIGN KEY ("template_id") REFERENCES "templates" ("id") ON DELETE RESTRICT ON UPDATE NO ACTION;
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_template_id_fkey"
    FOREIGN KEY ("template_id") REFERENCES "templates" ("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "template_views" ADD CONSTRAINT "template_views_template_id_fkey"
    FOREIGN KEY ("template_id") REFERENCES "templates" ("id") ON DELETE CASCADE ON UPDATE NO ACTION;

CREATE TABLE "user_template_shortlist" (
    "user_id" UUID NOT NULL REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    "template_id" UUID NOT NULL REFERENCES "templates" ("id") ON DELETE CASCADE ON UPDATE NO ACTION,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("user_id", "template_id")
);

-- One-time seed for fresh databases and any missing renderers. Existing editorial
-- decisions (status, title, version, capabilities, etc.) are never overwritten.
INSERT INTO "templates" ("slug", "title", "format", "occasions", "max_functions", "capabilities")
SELECT slug, title, 'ANIMATED', ARRAY['WEDDING'::"EventType"], 6,
       '{"celebrants":2,"family":true,"gallery":true}'::jsonb
FROM (VALUES
    ('bloom-and-brass', 'Bloom & Brass'),
    ('rambagh-palace', 'Rambagh Palace'),
    ('rosewater-folio', 'Rosewater Folio'),
    ('sheesh-mahal', 'Sheesh Mahal'),
    ('shubh-vivah', 'Shubh Vivah'),
    ('lotus-dawn', 'Lotus Dawn'),
    ('jashn-noir', 'Jashn'),
    ('mor-bagh', 'Mor Bagh'),
    ('mogra-tide', 'Mogra Tide'),
    ('shikara-lake', 'Shikara'),
    ('palace-express', 'Palace Express'),
    ('cedar-snow', 'Cedar & Snow'),
    ('fort-of-stars', 'Fort of Stars'),
    ('lakshmi-ashirwad', 'Lakshmi Ashirwad'),
    ('kedar-yatra', 'Kedar Yatra'),
    ('vrindavan-jhula', 'Vrindavan Jhula'),
    ('khatu-shyam', 'Khatu Shyam Ji'),
    ('ram-mandir', 'Ram Mandir'),
    ('devalaya-temple', 'Devalaya'),
    ('gulmohar-house', 'Gulmohar House'),
    ('kesar-baraat', 'Kesar Baraat'),
    ('blue-hour', 'Blue Hour'),
    ('gulab-silk', 'Gulab Silk'),
    ('deep-ganga', 'Deep Ganga'),
    ('pink-city-post', 'Pink City Post'),
    ('konkan-tide', 'Konkan Tide'),
    ('nilgiri-mist', 'Nilgiri Mist'),
    ('malabar-gold', 'Malabar Gold'),
    ('vinyl-vows', 'Vinyl Vows'),
    ('rang-rez', 'Rangrez'),
    ('champaa-temple', 'Champaa'),
    ('chand-bagh', 'Chand Bagh'),
    ('patang-sky', 'Patang'),
    ('rangoli-aangan', 'Rangoli'),
    ('akash-deep', 'Akash Deep')
) AS seed(slug, title)
ON CONFLICT ("slug") DO NOTHING;

INSERT INTO "templates" ("slug", "title", "format", "occasions", "max_functions", "capabilities")
SELECT slug, title, 'TWO_PAGE', ARRAY[occasion::"EventType"], 1,
       '{"celebrants":0,"family":false,"gallery":false}'::jsonb
FROM (VALUES
    ('ivory-marigold', 'Ivory Marigold', 'WEDDING'),
    ('indigo-heirloom', 'Indigo Heirloom', 'WEDDING'),
    ('champagne-evening', 'Champagne Evening', 'RECEPTION'),
    ('berry-birthday', 'Berry Birthday', 'BIRTHDAY'),
    ('olive-terracotta', 'Olive & Terracotta', 'HOUSEWARMING'),
    ('parrot-garden', 'Parrot Garden', 'WEDDING'),
    ('moonlit-lake', 'Moonlit Lake', 'WEDDING'),
    ('saffron-sun', 'Saffron Sun', 'WEDDING')
) AS seed(slug, title, occasion)
ON CONFLICT ("slug") DO NOTHING;

INSERT INTO "templates" ("slug", "title", "format", "occasions", "max_functions", "capabilities")
SELECT slug, title, 'VIDEO', ARRAY['WEDDING'::"EventType"], max_functions,
       jsonb_build_object('celebrants', 2, 'family', family, 'gallery', false)
FROM (VALUES
    ('siya-ram-mithila', 'Mithila', 7, true),
    ('siya-ram', 'Siya Ram', 7, true),
    ('noor-bagh', 'Noor Bagh', 3, false),
    ('jasmine-tide', 'Jasmine Tide', 3, false)
) AS seed(slug, title, max_functions, family)
ON CONFLICT ("slug") DO NOTHING;
COMMIT;
