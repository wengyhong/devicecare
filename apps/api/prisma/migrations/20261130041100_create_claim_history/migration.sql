-- CreateEnum
CREATE TYPE "ClaimHistoryAction" AS ENUM ('CLAIM_SUBMITTED', 'ASSESSOR_ASSIGNED', 'ASSESSMENT_STARTED', 'ASSESSMENT_COMPLETED', 'DECISION_RECORDED', 'ACTION_COMPLETED');

-- CreateTable
CREATE TABLE "ClaimHistory" (
    "id" UUID NOT NULL,
    "claimId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "claimVersion" INTEGER NOT NULL,
    "action" "ClaimHistoryAction" NOT NULL,
    "fromStatus" "ClaimStatus",
    "toStatus" "ClaimStatus" NOT NULL,
    "changes" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClaimHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClaimHistory_actorId_createdAt_idx" ON "ClaimHistory"("actorId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ClaimHistory_claimId_claimVersion_key" ON "ClaimHistory"("claimId", "claimVersion");

-- AddForeignKey
ALTER TABLE "ClaimHistory" ADD CONSTRAINT "ClaimHistory_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "Claim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClaimHistory" ADD CONSTRAINT "ClaimHistory_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ClaimHistory"
ADD CONSTRAINT "ClaimHistory_version_positive"
CHECK("claimVersion" > 0);
