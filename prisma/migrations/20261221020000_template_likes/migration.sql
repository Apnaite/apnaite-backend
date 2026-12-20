-- CreateTable
CREATE TABLE "user_template_likes" (
    "user_id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_template_likes_pkey" PRIMARY KEY ("user_id","template_id")
);

-- CreateIndex
CREATE INDEX "user_template_likes_template_idx" ON "user_template_likes"("template_id");

-- AddForeignKey
ALTER TABLE "user_template_likes" ADD CONSTRAINT "user_template_likes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "user_template_likes" ADD CONSTRAINT "user_template_likes_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "templates"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
