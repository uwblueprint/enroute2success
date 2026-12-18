-- stock_limit was a lifetime cap; stock_quantity is how many are left now.
ALTER TABLE "rewards" RENAME COLUMN "stock_limit" TO "stock_quantity";

UPDATE "rewards" r
SET "stock_quantity" = GREATEST(
  r."stock_quantity" - (
    SELECT COUNT(*) FROM "points_transactions" t
    WHERE t."reward_id" = r."id" AND t."kind" = 'redemption'
  ),
  0
)
WHERE r."stock_quantity" IS NOT NULL;

ALTER TABLE "rewards" DROP CONSTRAINT "rewards_stock_limit_positive";
ALTER TABLE "rewards" ADD CONSTRAINT "rewards_stock_quantity_non_negative" CHECK ("stock_quantity" IS NULL OR "stock_quantity" >= 0);
