-- AlterTable
ALTER TABLE "session_feedback" ADD COLUMN     "links" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "session_feedback_attachments" (
    "session_feedback_id" UUID NOT NULL,
    "file_id" UUID NOT NULL,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_feedback_attachments_pkey" PRIMARY KEY ("session_feedback_id","file_id")
);

-- CreateIndex
CREATE INDEX "session_feedback_attachments_file_id_idx" ON "session_feedback_attachments"("file_id");

-- AddForeignKey
ALTER TABLE "session_feedback_attachments" ADD CONSTRAINT "session_feedback_attachments_session_feedback_id_fkey" FOREIGN KEY ("session_feedback_id") REFERENCES "session_feedback"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "session_feedback_attachments" ADD CONSTRAINT "session_feedback_attachments_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

