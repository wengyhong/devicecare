import { PrismaClient } from '../generated/prisma/client.js';

export async function seedDemoStaffStore(
  prisma: PrismaClient,
  authUserId: string,
  storeCode: string,
) {
  const staff = await prisma.staffProfile.findUniqueOrThrow({
    where: {
      authUserId,
    },
    select: {
      id: true,
    },
  });

  const store = await prisma.store.findUniqueOrThrow({
    where: {
      code: storeCode,
    },
    select: {
      id: true,
    },
  });

  return prisma.staffStoreAssignment.upsert({
    where: {
      staffProfileId_storeId: {
        staffProfileId: staff.id,
        storeId: store.id,
      },
    },
    update: {},
    create: {
      staffProfileId: staff.id,
      storeId: store.id,
    },
  });
}
