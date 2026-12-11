ALTER TABLE "ApprovalRequest" ADD COLUMN "clientId" TEXT;
ALTER TABLE "ApprovalRequest" ADD COLUMN "fingerprint" TEXT;
CREATE INDEX "ApprovalRequest_shopId_requestedBy_status_fingerprint_idx" ON "ApprovalRequest"("shopId", "requestedBy", "status", "fingerprint");
