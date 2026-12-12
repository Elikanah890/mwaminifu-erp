ALTER TABLE "Expense" ADD COLUMN "shiftId" TEXT;
UPDATE "Expense" e
SET "shiftId" = s."id"
FROM "Shift" s
WHERE s."isActive" = true
  AND e."userId" = s."userId"
  AND e."shopId" = s."shopId"
  AND e."expenseDate" >= s."startedAt"
  AND e."shiftId" IS NULL;
