ALTER TABLE "Product" ADD COLUMN "maxDiscountType" TEXT NOT NULL DEFAULT 'PERCENT';
ALTER TABLE "Product" ADD COLUMN "maxDiscountValue" DOUBLE PRECISION NOT NULL DEFAULT 0;
UPDATE "Product" SET "maxDiscountValue" = "maxDiscountPercent";
