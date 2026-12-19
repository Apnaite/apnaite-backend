-- CreateEnum
CREATE TYPE "UserType" AS ENUM ('ANONYMOUS', 'REGISTERED');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "created_ip" INET,
ADD COLUMN     "type" "UserType" NOT NULL DEFAULT 'REGISTERED',
ALTER COLUMN "phone" DROP NOT NULL,
ALTER COLUMN "phone_verified_at" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "users_created_ip_idx" ON "users"("created_ip", "created_at" DESC);
