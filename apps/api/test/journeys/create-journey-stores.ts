import type { Prisma } from '../../src/generated/prisma/client.js';

export async function createJourneyStores(
  tx: Prisma.TransactionClient,
  runId: string,
) {
  const store1 = await tx.store.create({
    data: {
      code: `J1-${runId.slice(0, 8)}`,
      name: 'Fictional Journey Store 1',
    },
  });
  const store2 = await tx.store.create({
    data: {
      code: `J2-${runId.slice(0, 8)}`,
      name: 'Fictional Journey Store 2',
    },
  });

  return { store1, store2 };
}
