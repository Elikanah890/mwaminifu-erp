-- AlterTable
ALTER TABLE "OwnerCapitalTransaction" ADD COLUMN "method" TEXT;
ALTER TABLE "OwnerCapitalTransaction" ADD COLUMN "transactionDate" TIMESTAMP(3);
UPDATE "OwnerCapitalTransaction" SET "transactionDate" = "createdAt" WHERE "transactionDate" IS NULL;
ALTER TABLE "OwnerCapitalTransaction" ALTER COLUMN "transactionDate" SET NOT NULL;
ALTER TABLE "OwnerCapitalTransaction" ALTER COLUMN "transactionDate" SET DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE INDEX "OwnerCapitalTransaction_transactionDate_idx" ON "OwnerCapitalTransaction"("transactionDate");
