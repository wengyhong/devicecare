-- CreateEnum
CREATE TYPE "ReplyDraftReviewStatus" AS ENUM ('PENDING_REVIEW', 'REVIEWED');

-- CreateTable
CREATE TABLE "ReplyDraft" (
    "id" UUID NOT NULL,
    "claimId" UUID NOT NULL,
    "generatedById" UUID NOT NULL,
    "reviewedById" UUID,
    "subject" VARCHAR(200) NOT NULL,
    "body" VARCHAR(6000) NOT NULL,
    "references" JSONB NOT NULL,
    "reviewStatus" "ReplyDraftReviewStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "claimVersion" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "mode" VARCHAR(10) NOT NULL,
    "providerModel" VARCHAR(100),
    "promptVersion" VARCHAR(100) NOT NULL,
    "policyVersion" VARCHAR(100) NOT NULL,
    "reviewedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReplyDraft_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReplyDraft_claimId_createdAt_id_idx" ON "ReplyDraft"("claimId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "ReplyDraft_generatedById_idx" ON "ReplyDraft"("generatedById");

-- CreateIndex
CREATE INDEX "ReplyDraft_reviewedById_idx" ON "ReplyDraft"("reviewedById");

-- AddForeignKey
ALTER TABLE "ReplyDraft" ADD CONSTRAINT "ReplyDraft_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "Claim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReplyDraft" ADD CONSTRAINT "ReplyDraft_generatedById_fkey" FOREIGN KEY ("generatedById") REFERENCES "StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReplyDraft" ADD CONSTRAINT "ReplyDraft_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Draft and source claim versions must be positive.
ALTER TABLE "ReplyDraft"
ADD CONSTRAINT "ReplyDraft_versions_positive_check"
CHECK ("claimVersion" > 0 AND "version" > 0);

-- Generation metadata must match the selected mode.
ALTER TABLE "ReplyDraft"
ADD CONSTRAINT "ReplyDraft_generation_metadata_check"
CHECK (
  ("mode" = 'mock' AND "providerModel" IS NULL)
  OR
  (
    "mode" = 'gemini'
    AND "providerModel" IS NOT NULL
    AND length(btrim("providerModel")) > 0
  )
);

-- Review attribution must match the review status.
ALTER TABLE "ReplyDraft"
ADD CONSTRAINT "ReplyDraft_review_consistency_check"
CHECK (
  (
    "reviewStatus" = 'PENDING_REVIEW'
    AND "reviewedById" IS NULL
    AND "reviewedAt" IS NULL
  )
  OR
  (
    "reviewStatus" = 'REVIEWED'
    AND "reviewedById" IS NOT NULL
    AND "reviewedAt" IS NOT NULL
  )
);