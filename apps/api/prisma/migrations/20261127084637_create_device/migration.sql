-- CreateTable
CREATE TABLE "Device" (
    "id" UUID NOT NULL,
    "serialNumber" VARCHAR(100) NOT NULL,
    "brand" VARCHAR(100) NOT NULL,
    "modelName" VARCHAR(100) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Device_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Device_serialNumber_key" ON "Device"("serialNumber");
