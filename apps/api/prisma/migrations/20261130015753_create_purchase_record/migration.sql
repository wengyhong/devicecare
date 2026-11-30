-- CreateTable
CREATE TABLE "PurchaseRecord" (
    "id" UUID NOT NULL,
    "deviceId" UUID NOT NULL,
    "storeId" UUID NOT NULL,
    "purchasedOn" DATE NOT NULL,
    "warrantyMonths" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseRecord_deviceId_key" ON "PurchaseRecord"("deviceId");

-- CreateIndex
CREATE INDEX "PurchaseRecord_storeId_idx" ON "PurchaseRecord"("storeId");

-- AddForeignKey
ALTER TABLE "PurchaseRecord" ADD CONSTRAINT "PurchaseRecord_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseRecord" ADD CONSTRAINT "PurchaseRecord_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PurchaseRecord"
ADD CONSTRAINT "PurchaseRecord_warrantyMonths_positive"
CHECK("warrantyMonths" > 0);
