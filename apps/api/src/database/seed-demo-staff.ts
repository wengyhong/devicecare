import { PrismaClient, StaffRole } from '../generated/prisma/client.js';

export async function seedDemoStaff(prisma: PrismaClient, authUserId: string) {
  return prisma.staffProfile.upsert({
    where: { authUserId },
    update: {},
    create: {
      authUserId,
      displayName: 'Fictional Store Staff',
      role: StaffRole.STORE_STAFF,
      isActive: true,
    },
  });
}
