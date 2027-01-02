-- A selection link grants only the listed function IDs, even when more functions are added.
ALTER TYPE "LinkKind" ADD VALUE 'SELECTION';
ALTER TABLE "invite_links" ADD COLUMN "function_ids" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[];
