-- AlterTable
ALTER TABLE "CashTransaction" ADD COLUMN "method" TEXT;

-- CreateIndex
CREATE INDEX "CashTransaction_method_idx" ON "CashTransaction"("method");
