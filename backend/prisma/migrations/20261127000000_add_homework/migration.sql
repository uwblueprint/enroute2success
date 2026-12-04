-- CreateTable
CREATE TABLE "homework" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "receiver" INTEGER NOT NULL,
    "giver" UUID NOT NULL,
    "content" TEXT NOT NULL,
    "links" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "sent_at" TIMESTAMP(6),
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "homework_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "_HomeworkFiles" (
    "A" UUID NOT NULL,
    "B" UUID NOT NULL,

    CONSTRAINT "_HomeworkFiles_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE INDEX "homework_receiver_idx" ON "homework"("receiver");

-- CreateIndex
CREATE UNIQUE INDEX "homework_session_id_receiver_key" ON "homework"("session_id", "receiver");

-- CreateIndex
CREATE INDEX "_HomeworkFiles_B_index" ON "_HomeworkFiles"("B");

-- AddForeignKey
ALTER TABLE "homework" ADD CONSTRAINT "homework_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "session"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "homework" ADD CONSTRAINT "homework_receiver_fkey" FOREIGN KEY ("receiver") REFERENCES "students"("membership_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "homework" ADD CONSTRAINT "homework_giver_fkey" FOREIGN KEY ("giver") REFERENCES "staff_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_HomeworkFiles" ADD CONSTRAINT "_HomeworkFiles_A_fkey" FOREIGN KEY ("A") REFERENCES "files"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_HomeworkFiles" ADD CONSTRAINT "_HomeworkFiles_B_fkey" FOREIGN KEY ("B") REFERENCES "homework"("id") ON DELETE CASCADE ON UPDATE CASCADE;
