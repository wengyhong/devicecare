-- CreateTable
CREATE TABLE "OutboxRetryRequest" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "requestedById" UUID NOT NULL,
    "attemptCount" INTEGER NOT NULL,
    "previousAttemptLimit" INTEGER NOT NULL,
    "grantedAttemptLimit" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OutboxRetryRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OutboxRetryRequest_requestedById_idx" ON "OutboxRetryRequest"("requestedById");

-- CreateIndex
CREATE UNIQUE INDEX "OutboxRetryRequest_eventId_attemptCount_key" ON "OutboxRetryRequest"("eventId", "attemptCount");

-- AddForeignKey
ALTER TABLE "OutboxRetryRequest" ADD CONSTRAINT "OutboxRetryRequest_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "OutboxEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboxRetryRequest" ADD CONSTRAINT "OutboxRetryRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
