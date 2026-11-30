-- CreateTable
CREATE TABLE "StaffStoreAssignment" (
    "staffProfileId" UUID NOT NULL,
    "storeId" UUID NOT NULL,
    "assignedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StaffStoreAssignment_pkey" PRIMARY KEY ("staffProfileId","storeId")
);

-- CreateIndex
CREATE INDEX "StaffStoreAssignment_storeId_idx" ON "StaffStoreAssignment"("storeId");

-- AddForeignKey
ALTER TABLE "StaffStoreAssignment" ADD CONSTRAINT "StaffStoreAssignment_staffProfileId_fkey" FOREIGN KEY ("staffProfileId") REFERENCES "StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StaffStoreAssignment" ADD CONSTRAINT "StaffStoreAssignment_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
