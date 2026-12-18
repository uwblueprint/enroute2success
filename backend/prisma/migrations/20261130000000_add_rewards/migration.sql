-- CreateTable
CREATE TABLE "rewards" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "cost" INTEGER NOT NULL,
    "image_id" UUID,
    "redemption_limit" INTEGER,
    "stock_limit" INTEGER,
    "archived_at" TIMESTAMP(6),
    "created_at" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(6) NOT NULL,

    CONSTRAINT "rewards_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "rewards_image_id_idx" ON "rewards"("image_id");

-- AddForeignKey
ALTER TABLE "rewards" ADD CONSTRAINT "rewards_image_id_fkey" FOREIGN KEY ("image_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Prisma can't express these, so they live only in the migration.
ALTER TABLE "rewards" ADD CONSTRAINT "rewards_cost_positive" CHECK ("cost" > 0);
ALTER TABLE "rewards" ADD CONSTRAINT "rewards_redemption_limit_positive" CHECK ("redemption_limit" IS NULL OR "redemption_limit" > 0);
ALTER TABLE "rewards" ADD CONSTRAINT "rewards_stock_limit_positive" CHECK ("stock_limit" IS NULL OR "stock_limit" > 0);
