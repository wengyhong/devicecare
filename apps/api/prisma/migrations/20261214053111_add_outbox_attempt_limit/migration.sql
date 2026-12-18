-- AlterTable
ALTER TABLE "OutboxEvent" ADD COLUMN     "attemptLimit" INTEGER NOT NULL DEFAULT 5;
UPDATE "OutboxEvent"
SET "attemptLimit" = GREATEST(5, "attemptCount");

ALTER TABLE "OutboxEvent"
ADD CONSTRAINT "OutboxEvent_attemptLimit_positive"
CHECK ("attemptLimit" >= 1),
ADD CONSTRAINT "OutboxEvent_attemptLimit_covers_count"
CHECK ("attemptLimit" >= "attemptCount");