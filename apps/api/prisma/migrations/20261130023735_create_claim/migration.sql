-- CreateEnum
CREATE TYPE "ClaimStatus" AS ENUM ('SUBMITTED', 'ASSESSMENT', 'DECISION_PENDING', 'ACTION_IN_PROGRESS', 'RESOLVED');

-- CreateEnum
CREATE TYPE "ClaimType" AS ENUM ('RETURN', 'WARRANTY');

-- CreateTable
CREATE TABLE "Claim" (
    "id" UUID NOT NULL,
    "purchaseRecordId" UUID NOT NULL,
    "submittedById" UUID NOT NULL,
    "assignedAssessorId" UUID,
    "type" "ClaimType" NOT NULL,
    "status" "ClaimStatus" NOT NULL DEFAULT 'SUBMITTED',
    "description" VARCHAR(2000) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "resolvedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Claim_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Claim_purchaseRecordId_idx" ON "Claim"("purchaseRecordId");

-- CreateIndex
CREATE INDEX "Claim_submittedById_idx" ON "Claim"("submittedById");

-- CreateIndex
CREATE INDEX "Claim_assignedAssessorId_idx" ON "Claim"("assignedAssessorId");

-- CreateIndex
CREATE INDEX "Claim_status_createdAt_idx" ON "Claim"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "Claim" ADD CONSTRAINT "Claim_purchaseRecordId_fkey" FOREIGN KEY ("purchaseRecordId") REFERENCES "PurchaseRecord"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Claim" ADD CONSTRAINT "Claim_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Claim" ADD CONSTRAINT "Claim_assignedAssessorId_fkey" FOREIGN KEY ("assignedAssessorId") REFERENCES "StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Claim"
ADD CONSTRAINT "Claim_version_positive"
CHECK ("version" > 0);

-- Resolved status with a resolution timestamp.
-- Any other status without a resolution timestamp.
ALTER TABLE "Claim"
ADD CONSTRAINT "Claim_resolution_consistent"
CHECK(
    ("status" = 'RESOLVED' AND "resolvedAt" IS NOT NULL)
    OR
    ("status" <> 'RESOLVED' AND "resolvedAt" IS NULL)
);