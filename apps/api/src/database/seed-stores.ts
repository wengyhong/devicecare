import type { PrismaClient } from '../generated/prisma/client.js';

export async function seedStores(prisma: PrismaClient): Promise<void> {
  const stores = [
    { code: 'KL001', name: 'DeviceCare Demo Central' },
    { code: 'PG001', name: 'DeviceCare Demo North' },
  ];

  await Promise.all(
    stores.map((store) =>
      prisma.store.upsert({
        where: { code: store.code },
        create: store,
        update: { name: store.name },
      }),
    ),
  );
}
