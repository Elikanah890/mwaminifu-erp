ALTER TABLE "CreditPayment" ADD COLUMN "reference" TEXT;
ALTER TABLE "CreditPayment" ADD COLUMN "receiptNumber" TEXT;
CREATE UNIQUE INDEX "CreditPayment_receiptNumber_key" ON "CreditPayment"("receiptNumber");
