/*
  Warnings:

  - Added the required column `role` to the `StaffProfile` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "StaffRole" AS ENUM ('STORE_STAFF', 'WAREHOUSE_STAFF', 'SUPPORT_STAFF', 'ADMIN');

-- AlterTable
ALTER TABLE "StaffProfile" ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "role" "StaffRole" NOT NULL;
