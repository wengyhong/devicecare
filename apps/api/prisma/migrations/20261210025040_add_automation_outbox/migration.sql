-- CreateEnum
CREATE TYPE "OutboxStatus" AS ENUM ('PENDING', 'PROCESSING', 'DELIVERED', 'FAILED');

-- CreateEnum
CREATE TYPE "OutboxAttemptStatus" AS ENUM ('STARTED', 'SUCCEEDED', 'FAILED', 'LEASE_EXPIRED');

-- CreateTable
CREATE TABLE "OutboxEvent" (
    "id" UUID NOT NULL,
    "claimId" UUID NOT NULL,
    "eventType" VARCHAR(100) NOT NULL,
    "schemaVersion" INTEGER NOT NULL DEFAULT 1,
    "payload" JSONB NOT NULL,
    "deduplicationKey" VARCHAR(200) NOT NULL,
    "status" "OutboxStatus" NOT NULL DEFAULT 'PENDING',
    "occurredAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseToken" UUID,
    "leaseExpiresAt" TIMESTAMPTZ(3),
    "deliveredAt" TIMESTAMPTZ(3),
    "lastError" VARCHAR(1000),

    CONSTRAINT "OutboxEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutboxDeliveryAttempt" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "leaseToken" UUID NOT NULL,
    "status" "OutboxAttemptStatus" NOT NULL DEFAULT 'STARTED',
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(3),
    "httpStatus" INTEGER,
    "error" VARCHAR(1000),

    CONSTRAINT "OutboxDeliveryAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OutboxEvent_deduplicationKey_key" ON "OutboxEvent"("deduplicationKey");

-- CreateIndex
CREATE INDEX "OutboxEvent_claimId_occurredAt_idx" ON "OutboxEvent"("claimId", "occurredAt");

-- CreateIndex
CREATE INDEX "OutboxEvent_status_nextAttemptAt_idx" ON "OutboxEvent"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "OutboxEvent_status_leaseExpiresAt_idx" ON "OutboxEvent"("status", "leaseExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "OutboxDeliveryAttempt_leaseToken_key" ON "OutboxDeliveryAttempt"("leaseToken");

-- CreateIndex
CREATE UNIQUE INDEX "OutboxDeliveryAttempt_eventId_attemptNumber_key" ON "OutboxDeliveryAttempt"("eventId", "attemptNumber");

-- AddForeignKey
ALTER TABLE "OutboxEvent" ADD CONSTRAINT "OutboxEvent_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "Claim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboxDeliveryAttempt" ADD CONSTRAINT "OutboxDeliveryAttempt_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "OutboxEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "OutboxEvent"
ADD CONSTRAINT "OutboxEvent_schemaVersion_positive"
CHECK ("schemaVersion" >= 1),
ADD CONSTRAINT "OutboxEvent_attemptCount_nonnegative"
CHECK ("attemptCount" >= 0),
ADD CONSTRAINT "OutboxEvent_payload_object"
CHECK (jsonb_typeof("payload") = 'object');

ALTER TABLE "OutboxEvent"
ADD CONSTRAINT "OutboxEvent_processing_lease"
CHECK (
  (
    "status" = 'PROCESSING'
    AND "leaseToken" IS NOT NULL
    AND "leaseExpiresAt" IS NOT NULL
  )
  OR
  (
    "status" <> 'PROCESSING'
    AND "leaseToken" IS NULL
    AND "leaseExpiresAt" IS NULL
  )
),
ADD CONSTRAINT "OutboxEvent_delivered_timestamp"
CHECK (
  ("status" = 'DELIVERED') = ("deliveredAt" IS NOT NULL)
);

ALTER TABLE "OutboxDeliveryAttempt"
ADD CONSTRAINT "OutboxDeliveryAttempt_number_positive"
CHECK ("attemptNumber" >= 1),
ADD CONSTRAINT "OutboxDeliveryAttempt_finished_timestamp"
CHECK (
  ("status" = 'STARTED') = ("finishedAt" IS NULL)
),
ADD CONSTRAINT "OutboxDeliveryAttempt_timestamp_order"
CHECK ("finishedAt" >= "startedAt"),
ADD CONSTRAINT "OutboxDeliveryAttempt_http_status_range"
CHECK ("httpStatus" BETWEEN 100 AND 599),
ADD CONSTRAINT "OutboxDeliveryAttempt_success_http_status"
CHECK (
  "status" <> 'SUCCEEDED'
  OR (
    "httpStatus" IS NOT NULL
    AND "httpStatus" BETWEEN 200 AND 299
  )
);
