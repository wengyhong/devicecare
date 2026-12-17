CREATE TABLE "ReplyDraftDeletion" (
  "id" UUID NOT NULL,
  "claimId" UUID NOT NULL,
  "deletedById" UUID NOT NULL,
  "draftVersion" INTEGER NOT NULL,
  "deletedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReplyDraftDeletion_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReplyDraftDeletion_version_positive" CHECK ("draftVersion" > 0)
);

CREATE INDEX "ReplyDraftDeletion_claimId_idx" ON "ReplyDraftDeletion"("claimId");
CREATE INDEX "ReplyDraftDeletion_deletedById_idx" ON "ReplyDraftDeletion"("deletedById");

ALTER TABLE "ReplyDraftDeletion" ADD CONSTRAINT "ReplyDraftDeletion_claimId_fkey"
  FOREIGN KEY ("claimId") REFERENCES "Claim"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReplyDraftDeletion" ADD CONSTRAINT "ReplyDraftDeletion_deletedById_fkey"
  FOREIGN KEY ("deletedById") REFERENCES "StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
