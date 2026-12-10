ALTER TABLE "Purchase" ADD COLUMN "type" TEXT NOT NULL DEFAULT 'STOCK';
ALTER TABLE "Purchase" ADD COLUMN "description" TEXT;
ALTER TABLE "Purchase" ADD COLUMN "paymentMethod" TEXT;
ALTER TABLE "Purchase" ADD COLUMN "paymentReference" TEXT;
ALTER TABLE "Purchase" ADD COLUMN "paidAt" TIMESTAMP(3);
ALTER TABLE "Purchase" ADD COLUMN "expenseId" TEXT;
CREATE INDEX "Purchase_type_idx" ON "Purchase"("type");

CREATE TABLE "BusinessAsset" (
  "id" TEXT NOT NULL,
  "shopId" TEXT NOT NULL,
  "purchaseId" TEXT,
  "supplierId" TEXT,
  "name" TEXT NOT NULL,
  "amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "acquiredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BusinessAsset_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "BusinessAsset_shopId_idx" ON "BusinessAsset"("shopId");
CREATE INDEX "BusinessAsset_purchaseId_idx" ON "BusinessAsset"("purchaseId");
