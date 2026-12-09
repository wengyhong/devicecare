-- CreateEnum
CREATE TYPE "AttachmentStatus" AS ENUM ('PENDING', 'AVAILABLE', 'CLEANUP_PENDING');

-- CreateTable
CREATE TABLE "Attachment" (
    "id" UUID NOT NULL,
    "claimId" UUID NOT NULL,
    "uploadedById" UUID NOT NULL,
    "bucket" VARCHAR(100) NOT NULL,
    "objectPath" VARCHAR(500) NOT NULL,
    "mimeType" VARCHAR(100) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "status" "AttachmentStatus" NOT NULL DEFAULT 'PENDING',
    "availableAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Attachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Attachment_claimId_createdAt_idx" ON "Attachment"("claimId", "createdAt");

-- CreateIndex
CREATE INDEX "Attachment_uploadedById_idx" ON "Attachment"("uploadedById");

-- CreateIndex
CREATE INDEX "Attachment_status_updatedAt_idx" ON "Attachment"("status", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Attachment_bucket_objectPath_key" ON "Attachment"("bucket", "objectPath");

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "Claim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Attachment"
ADD CONSTRAINT "Attachment_sizeBytes_check"
CHECK ("sizeBytes" >= 1 AND "sizeBytes" <= 5242880);

ALTER TABLE "Attachment"
ADD CONSTRAINT "Attachment_mimeType_check"
CHECK ("mimeType" IN (
  'image/jpeg',
  'image/png',
  'image/webp'
));

ALTER TABLE "Attachment"
ADD CONSTRAINT "Attachment_availableAt_check"
CHECK (
  ("status" = 'AVAILABLE' AND "availableAt" IS NOT NULL)
  OR
  ("status" IN ('PENDING', 'CLEANUP_PENDING') AND "availableAt" IS NULL)
);

ALTER TABLE "Attachment"
ADD CONSTRAINT "Attachment_storageReference_check"
CHECK (
  length(btrim("bucket")) > 0
  AND length(btrim("objectPath")) > 0
);