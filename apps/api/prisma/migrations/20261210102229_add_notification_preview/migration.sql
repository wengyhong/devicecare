-- CreateTable
CREATE TABLE "NotificationPreview" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" VARCHAR(2000) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationPreview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "NotificationPreview_eventId_key" ON "NotificationPreview"("eventId");

-- CreateIndex
CREATE INDEX "NotificationPreview_createdAt_id_idx" ON "NotificationPreview"("createdAt", "id");

-- AddForeignKey
ALTER TABLE "NotificationPreview" ADD CONSTRAINT "NotificationPreview_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "OutboxEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Require visible content; spaces, tabs, and line breaks alone are not content.
ALTER TABLE "NotificationPreview"
ADD CONSTRAINT "NotificationPreview_title_nonblank"
CHECK ("title" ~ '[^[:space:]]'),
ADD CONSTRAINT "NotificationPreview_body_nonblank"
CHECK ("body" ~ '[^[:space:]]');
