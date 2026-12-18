import { randomUUID } from 'node:crypto';
import { StaffRole } from '../../src/generated/prisma/enums.js';
import type { Prisma } from '../../src/generated/prisma/client.js';
import { createJourneyStores } from './create-journey-stores.js';
import { createJourneyStaff } from './create-journey-staff.js';

export type JourneyAuthUserIds = {
  store1: string;
  store2: string;
  warehouse: string;
  admin: string;
  support: string;
};

export async function createJourneyFixtures(
  tx: Prisma.TransactionClient,
  authUserIds: JourneyAuthUserIds,
) {
  const runId = randomUUID();
  const stores = await createJourneyStores(tx, runId);
  const store1 = await createJourneyStaff(
    tx,
    authUserIds.store1,
    'Fictional Journey Store 1 Staff',
    StaffRole.STORE_STAFF,
    [stores.store1.id],
  );
  const store2 = await createJourneyStaff(
    tx,
    authUserIds.store2,
    'Fictional Journey Store 2 Staff',
    StaffRole.STORE_STAFF,
    [stores.store2.id],
  );
  const warehouse = await createJourneyStaff(
    tx,
    authUserIds.warehouse,
    'Fictional Journey Warehouse Staff',
    StaffRole.WAREHOUSE_STAFF,
  );
  const admin = await createJourneyStaff(
    tx,
    authUserIds.admin,
    'Fictional Journey Admin',
    StaffRole.ADMIN,
  );
  const support = await createJourneyStaff(
    tx,
    authUserIds.support,
    'Fictional Journey Support Staff',
    StaffRole.SUPPORT_STAFF,
    [stores.store1.id],
  );

  return {
    runId,
    stores,
    staff: { store1, store2, warehouse, admin, support },
  };
}
