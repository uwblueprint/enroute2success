-- CreateEnum
CREATE TYPE "points_transaction_kind" AS ENUM ('redemption', 'adjustment');

-- CreateTable
CREATE TABLE "points_transactions" (
    "id" UUID NOT NULL,
    "membership_id" INTEGER NOT NULL,
    "kind" "points_transaction_kind" NOT NULL,
    "amount" INTEGER NOT NULL,
    "reward_id" UUID,
    "note" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "points_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "points_transactions_membership_id_created_at_idx" ON "points_transactions"("membership_id", "created_at");

-- CreateIndex
CREATE INDEX "points_transactions_reward_id_membership_id_idx" ON "points_transactions"("reward_id", "membership_id");

-- CreateIndex
CREATE INDEX "points_transactions_created_by_idx" ON "points_transactions"("created_by");

-- AddForeignKey
ALTER TABLE "points_transactions" ADD CONSTRAINT "points_transactions_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "students"("membership_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "points_transactions" ADD CONSTRAINT "points_transactions_reward_id_fkey" FOREIGN KEY ("reward_id") REFERENCES "rewards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "points_transactions" ADD CONSTRAINT "points_transactions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Prisma can't express these, so they live only in the migration.
ALTER TABLE "points_transactions" ADD CONSTRAINT "points_transactions_reward_iff_redemption"
  CHECK (("kind" = 'redemption') = ("reward_id" IS NOT NULL));
ALTER TABLE "points_transactions" ADD CONSTRAINT "points_transactions_amount_nonzero" CHECK ("amount" <> 0);
ALTER TABLE "points_transactions" ADD CONSTRAINT "points_transactions_redemption_negative"
  CHECK ("kind" <> 'redemption' OR "amount" < 0);
