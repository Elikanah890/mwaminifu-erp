ALTER TABLE "Product" ADD COLUMN "hasExpiry" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Product" ADD COLUMN "expiryDate" TIMESTAMP(3);
ALTER TABLE "Product" ADD COLUMN "expiryWarnDays" INTEGER NOT NULL DEFAULT 30;

CREATE TABLE "DamageReport" (
  "id" TEXT NOT NULL,
  "shopId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "productName" TEXT NOT NULL,
  "quantity" DOUBLE PRECISION NOT NULL,
  "damageType" TEXT NOT NULL,
  "notes" TEXT,
  "imageUrl" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "decision" TEXT,
  "damagedPrice" DOUBLE PRECISION,
  "lossAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "reportedBy" TEXT NOT NULL,
  "decidedBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  CONSTRAINT "DamageReport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DamageReport_shopId_status_idx" ON "DamageReport"("shopId", "status");
CREATE INDEX "DamageReport_productId_idx" ON "DamageReport"("productId");
