-- CreateEnum
CREATE TYPE "EventType" AS ENUM ('WEDDING', 'ENGAGEMENT', 'RECEPTION', 'BIRTHDAY', 'ANNIVERSARY', 'HOUSEWARMING', 'BABY_SHOWER', 'NAMING_CEREMONY', 'MUNDAN', 'PUJA', 'REUNION', 'CORPORATE', 'OTHER');

-- CreateEnum
CREATE TYPE "EventStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'CANCELLED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "Side" AS ENUM ('BRIDE', 'GROOM', 'BOTH', 'NONE');

-- CreateEnum
CREATE TYPE "MemberRole" AS ENUM ('OWNER', 'EDITOR', 'GUEST_MANAGER', 'VIEWER');

-- CreateEnum
CREATE TYPE "PersonRole" AS ENUM ('BRIDE', 'GROOM', 'CELEBRANT', 'HOST', 'PARENT', 'GRANDPARENT', 'SIBLING', 'CONTACT', 'OTHER');

-- CreateEnum
CREATE TYPE "FunctionKind" AS ENUM ('ROKA', 'ENGAGEMENT', 'HALDI', 'MEHENDI', 'SANGEET', 'COCKTAIL', 'TILAK', 'BARAAT', 'WEDDING', 'RECEPTION', 'PUJA', 'PARTY', 'CUSTOM');

-- CreateEnum
CREATE TYPE "FunctionAudience" AS ENUM ('ALL_INVITEES', 'RESTRICTED');

-- CreateEnum
CREATE TYPE "FunctionStatus" AS ENUM ('SCHEDULED', 'POSTPONED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DesignFormat" AS ENUM ('ANIMATED', 'ONE_PAGE', 'TWO_PAGE', 'CARD', 'PHOTO', 'STORY', 'PRINT_PDF', 'VIDEO', 'CARTOON', 'AI_VIDEO');

-- CreateEnum
CREATE TYPE "TemplateStatus" AS ENUM ('ACTIVE', 'HIDDEN', 'RETIRED');

-- CreateEnum
CREATE TYPE "LinkKind" AS ENUM ('PERSONAL', 'GROUP', 'OPEN');

-- CreateTable
CREATE TABLE "events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "type" "EventType" NOT NULL,
    "title" TEXT NOT NULL,
    "status" "EventStatus" NOT NULL DEFAULT 'PUBLISHED',
    "date" DATE,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "language" TEXT NOT NULL DEFAULT 'en',
    "story" JSONB,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "manage_token_hash" BYTEA NOT NULL,
    "primary_venue_id" UUID,
    "created_ip" INET,
    "published_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_members" (
    "event_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "MemberRole" NOT NULL,
    "side" "Side" NOT NULL DEFAULT 'NONE',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_members_pkey" PRIMARY KEY ("event_id","user_id")
);

-- CreateTable
CREATE TABLE "event_people" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "event_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "role" "PersonRole" NOT NULL,
    "side" "Side" NOT NULL DEFAULT 'NONE',
    "display_name" TEXT NOT NULL,
    "full_name" TEXT,
    "relation" TEXT,
    "phone" TEXT,
    "show_phone" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "event_people_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "venues" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "event_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "map_url" TEXT,
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "notes" TEXT,

    CONSTRAINT "venues_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_functions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "event_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" "FunctionKind" NOT NULL DEFAULT 'CUSTOM',
    "name" TEXT NOT NULL,
    "description" TEXT,
    "date" DATE,
    "start_time" TEXT,
    "end_time" TEXT,
    "venue_id" UUID,
    "dress_code" TEXT,
    "audience" "FunctionAudience" NOT NULL DEFAULT 'ALL_INVITEES',
    "status" "FunctionStatus" NOT NULL DEFAULT 'SCHEDULED',
    "status_note" TEXT,

    CONSTRAINT "event_functions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "function_schedule_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "function_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "time" TEXT,
    "title" TEXT NOT NULL,
    "note" TEXT,

    CONSTRAINT "function_schedule_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "templates" (
    "id" TEXT NOT NULL,
    "format" "DesignFormat" NOT NULL,
    "title" TEXT NOT NULL,
    "occasions" "EventType"[],
    "version" INTEGER NOT NULL DEFAULT 1,
    "min_functions" INTEGER NOT NULL DEFAULT 1,
    "max_functions" INTEGER,
    "capabilities" JSONB NOT NULL DEFAULT '{}',
    "status" "TemplateStatus" NOT NULL DEFAULT 'ACTIVE',
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "designs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "event_id" UUID NOT NULL,
    "template_id" TEXT NOT NULL,
    "template_version" INTEGER NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'Main',
    "language" TEXT NOT NULL DEFAULT 'en',
    "side" "Side" NOT NULL DEFAULT 'NONE',
    "customization" JSONB NOT NULL DEFAULT '{}',
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "designs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invite_links" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "event_id" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "kind" "LinkKind" NOT NULL,
    "design_id" UUID,
    "label" TEXT,
    "expires_at" TIMESTAMPTZ,
    "revoked_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invite_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "events_manage_token_hash_key" ON "events"("manage_token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "events_primary_venue_id_key" ON "events"("primary_venue_id");

-- CreateIndex
CREATE INDEX "events_created_ip_idx" ON "events"("created_ip", "created_at" DESC);

-- CreateIndex
CREATE INDEX "event_members_user_idx" ON "event_members"("user_id");

-- CreateIndex
CREATE INDEX "event_people_event_idx" ON "event_people"("event_id", "position");

-- CreateIndex
CREATE INDEX "venues_event_idx" ON "venues"("event_id");

-- CreateIndex
CREATE INDEX "event_functions_event_idx" ON "event_functions"("event_id", "position");

-- CreateIndex
CREATE INDEX "function_schedule_function_idx" ON "function_schedule_items"("function_id", "position");

-- CreateIndex
CREATE INDEX "designs_event_idx" ON "designs"("event_id");

-- CreateIndex
CREATE UNIQUE INDEX "invite_links_token_key" ON "invite_links"("token");

-- CreateIndex
CREATE INDEX "invite_links_event_idx" ON "invite_links"("event_id");

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "events_primary_venue_id_fkey" FOREIGN KEY ("primary_venue_id") REFERENCES "venues"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "event_members" ADD CONSTRAINT "event_members_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "event_members" ADD CONSTRAINT "event_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "event_people" ADD CONSTRAINT "event_people_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "venues" ADD CONSTRAINT "venues_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "event_functions" ADD CONSTRAINT "event_functions_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "event_functions" ADD CONSTRAINT "event_functions_venue_id_fkey" FOREIGN KEY ("venue_id") REFERENCES "venues"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "function_schedule_items" ADD CONSTRAINT "function_schedule_items_function_id_fkey" FOREIGN KEY ("function_id") REFERENCES "event_functions"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "designs" ADD CONSTRAINT "designs_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "designs" ADD CONSTRAINT "designs_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "templates"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "invite_links" ADD CONSTRAINT "invite_links_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "invite_links" ADD CONSTRAINT "invite_links_design_id_fkey" FOREIGN KEY ("design_id") REFERENCES "designs"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
