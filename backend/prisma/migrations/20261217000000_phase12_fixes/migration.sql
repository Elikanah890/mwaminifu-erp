ALTER TABLE "CashTransaction" ADD COLUMN "shiftId" TEXT;
CREATE INDEX "CashTransaction_shiftId_idx" ON "CashTransaction"("shiftId");

ALTER TABLE "StockAdjustment" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'MANUAL';
UPDATE "StockAdjustment" SET "source" = 'SALE' WHERE "reason" IN ('Sale', 'Sale (offline)');
UPDATE "StockAdjustment" SET "source" = 'STOCK_COUNT' WHERE "reason" IN ('Stock count shortage', 'Stock count surplus', 'STOCK_COUNT');
UPDATE "StockAdjustment" SET "source" = 'MANUAL' WHERE "reason" = 'Stock count correction';

UPDATE "CashTransaction" ct
SET "shiftId" = s."id"
FROM "Shift" s
WHERE s."isActive" = true
  AND ct."userId" = s."userId"
  AND ct."shopId" = s."shopId"
  AND ct."createdAt" >= s."startedAt"
  AND ct."shiftId" IS NULL
  AND ct."method" = 'cash';
