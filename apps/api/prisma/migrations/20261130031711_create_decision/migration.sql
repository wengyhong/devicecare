-- CreateEnum
CREATE TYPE "DecisionOutcome" AS ENUM ('REPAIR', 'REPLACEMENT', 'REJECTION');

-- CreateTable
CREATE TABLE "Decision" (
    "id" UUID NOT NULL,
    "claimId" UUID NOT NULL,
    "decidedById" UUID NOT NULL,
    "outcome" "DecisionOutcome" NOT NULL,
    "rejectionReason" VARCHAR(2000),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Decision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Decision_claimId_key" ON "Decision"("claimId");

-- CreateIndex
CREATE INDEX "Decision_decidedById_idx" ON "Decision"("decidedById");

-- AddForeignKey
ALTER TABLE "Decision" ADD CONSTRAINT "Decision_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "Claim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Decision" ADD CONSTRAINT "Decision_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Decision"
ADD CONSTRAINT "Decision_rejectionReason_consistent"
CHECK(
    ("rejectionReason" IS NOT NULL AND "outcome" = 'REJECTION'  AND "rejectionReason" ~ '[^[:space:]]')
    OR
    ("rejectionReason" IS NULL AND "outcome" <> 'REJECTION')

);
