-- CreateTable
CREATE TABLE "rsvps" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "link_id" UUID NOT NULL,
    "guest_id" UUID,
    "browser_hash" BYTEA,
    "name" TEXT NOT NULL,
    "wish" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rsvps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rsvp_answers" (
    "rsvp_id" UUID NOT NULL,
    "function_id" UUID NOT NULL,
    "adults" INTEGER NOT NULL,
    "children" INTEGER NOT NULL,

    CONSTRAINT "rsvp_answers_pkey" PRIMARY KEY ("rsvp_id","function_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "rsvps_guest_id_key" ON "rsvps"("guest_id");

-- CreateIndex
CREATE INDEX "rsvps_link_created_idx" ON "rsvps"("link_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "rsvps_link_id_browser_hash_key" ON "rsvps"("link_id", "browser_hash");

-- CreateIndex
CREATE INDEX "rsvp_answers_function_idx" ON "rsvp_answers"("function_id");

-- AddForeignKey
ALTER TABLE "rsvps" ADD CONSTRAINT "rsvps_link_id_fkey" FOREIGN KEY ("link_id") REFERENCES "invite_links"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "rsvps" ADD CONSTRAINT "rsvps_guest_id_fkey" FOREIGN KEY ("guest_id") REFERENCES "guests"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "rsvp_answers" ADD CONSTRAINT "rsvp_answers_rsvp_id_fkey" FOREIGN KEY ("rsvp_id") REFERENCES "rsvps"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "rsvp_answers" ADD CONSTRAINT "rsvp_answers_function_id_fkey" FOREIGN KEY ("function_id") REFERENCES "event_functions"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
