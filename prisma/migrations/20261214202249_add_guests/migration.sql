-- CreateEnum
CREATE TYPE "OverrideAccess" AS ENUM ('ALLOW', 'DENY');

-- CreateEnum
CREATE TYPE "Channel" AS ENUM ('WHATSAPP_MANUAL', 'WHATSAPP_API', 'SMS', 'EMAIL');

-- AlterTable
ALTER TABLE "invite_links" ADD COLUMN     "first_opened_at" TIMESTAMPTZ,
ADD COLUMN     "group_id" UUID,
ADD COLUMN     "guest_id" UUID,
ADD COLUMN     "last_opened_at" TIMESTAMPTZ,
ADD COLUMN     "open_count" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "guest_groups" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "event_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "side" "Side" NOT NULL DEFAULT 'NONE',
    "position" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guest_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "group_functions" (
    "group_id" UUID NOT NULL,
    "function_id" UUID NOT NULL,

    CONSTRAINT "group_functions_pkey" PRIMARY KEY ("group_id","function_id")
);

-- CreateTable
CREATE TABLE "guests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "event_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "salutation" TEXT,
    "phone" TEXT,
    "side" "Side" NOT NULL DEFAULT 'NONE',
    "max_adults" INTEGER NOT NULL DEFAULT 2,
    "max_children" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "guest_group_members" (
    "guest_id" UUID NOT NULL,
    "group_id" UUID NOT NULL,

    CONSTRAINT "guest_group_members_pkey" PRIMARY KEY ("guest_id","group_id")
);

-- CreateTable
CREATE TABLE "guest_function_overrides" (
    "guest_id" UUID NOT NULL,
    "function_id" UUID NOT NULL,
    "access" "OverrideAccess" NOT NULL,

    CONSTRAINT "guest_function_overrides_pkey" PRIMARY KEY ("guest_id","function_id")
);

-- CreateTable
CREATE TABLE "deliveries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "event_id" UUID NOT NULL,
    "guest_id" UUID NOT NULL,
    "link_id" UUID NOT NULL,
    "channel" "Channel" NOT NULL,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "guest_groups_event_name_key" ON "guest_groups"("event_id", "name");

-- CreateIndex
CREATE INDEX "group_functions_function_idx" ON "group_functions"("function_id");

-- CreateIndex
CREATE INDEX "guests_event_name_idx" ON "guests"("event_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "guests_event_phone_key" ON "guests"("event_id", "phone");

-- CreateIndex
CREATE INDEX "guest_group_members_group_idx" ON "guest_group_members"("group_id");

-- CreateIndex
CREATE INDEX "guest_function_overrides_function_idx" ON "guest_function_overrides"("function_id");

-- CreateIndex
CREATE INDEX "deliveries_guest_idx" ON "deliveries"("guest_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "deliveries_event_idx" ON "deliveries"("event_id");

-- CreateIndex
CREATE INDEX "invite_links_guest_idx" ON "invite_links"("guest_id");

-- CreateIndex
CREATE INDEX "invite_links_group_idx" ON "invite_links"("group_id");

-- AddForeignKey
ALTER TABLE "invite_links" ADD CONSTRAINT "invite_links_guest_id_fkey" FOREIGN KEY ("guest_id") REFERENCES "guests"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "invite_links" ADD CONSTRAINT "invite_links_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "guest_groups"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "guest_groups" ADD CONSTRAINT "guest_groups_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "group_functions" ADD CONSTRAINT "group_functions_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "guest_groups"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "group_functions" ADD CONSTRAINT "group_functions_function_id_fkey" FOREIGN KEY ("function_id") REFERENCES "event_functions"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "guests" ADD CONSTRAINT "guests_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "guest_group_members" ADD CONSTRAINT "guest_group_members_guest_id_fkey" FOREIGN KEY ("guest_id") REFERENCES "guests"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "guest_group_members" ADD CONSTRAINT "guest_group_members_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "guest_groups"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "guest_function_overrides" ADD CONSTRAINT "guest_function_overrides_guest_id_fkey" FOREIGN KEY ("guest_id") REFERENCES "guests"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "guest_function_overrides" ADD CONSTRAINT "guest_function_overrides_function_id_fkey" FOREIGN KEY ("function_id") REFERENCES "event_functions"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_guest_id_fkey" FOREIGN KEY ("guest_id") REFERENCES "guests"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_link_id_fkey" FOREIGN KEY ("link_id") REFERENCES "invite_links"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
