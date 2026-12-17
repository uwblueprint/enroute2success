-- AlterTable
-- Existing upload URLs were issued with a 5-minute lifetime.
ALTER TABLE "files" ADD COLUMN     "upload_expires_at" TIMESTAMP(6);
UPDATE "files" SET "upload_expires_at" = "created_at" + INTERVAL '5 minutes';
ALTER TABLE "files" ALTER COLUMN "upload_expires_at" SET NOT NULL;

-- CreateTable
CREATE TABLE "storage_deletions" (
    "storage_key" TEXT NOT NULL,
    "not_before" TIMESTAMP(6) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "storage_deletions_pkey" PRIMARY KEY ("storage_key")
);

-- CreateIndex
CREATE INDEX "storage_deletions_not_before_idx" ON "storage_deletions"("not_before");
