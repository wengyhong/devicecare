import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from '@jest/globals';
import { StaffAccessService } from '../src/auth/staff-access.service.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/enums.js';
import { loadTestDatabaseUrl } from './helpers/test-database.js';
import { createJourneyFixtures } from './journeys/create-journey-fixtures.js';
import type { JourneyAuthUserIds } from './journeys/create-journey-fixtures.js';
import { cleanupJourneyData } from './journeys/cleanup-journey-data.js';
import { toJourneyManifest } from './journeys/journey-manifest.js';

describe('Journey fixture database setup', () => {
  let prisma: PrismaService;
  let authUserIds: JourneyAuthUserIds;
  let storeIds: string[];

  beforeAll(async () => {
    prisma = new PrismaService(loadTestDatabaseUrl());
    await prisma.$connect();
  });

  beforeEach(() => {
    authUserIds = {
      store1: randomUUID(),
      store2: randomUUID(),
      warehouse: randomUUID(),
      admin: randomUUID(),
      support: randomUUID(),
    };
    storeIds = [];
  });

  afterEach(async () => {
    const identities = Object.values(authUserIds);
    await prisma.$transaction(async (tx) => {
      await tx.staffStoreAssignment.deleteMany({
        where: { staffProfile: { authUserId: { in: identities } } },
      });
      await tx.staffProfile.deleteMany({
        where: { authUserId: { in: identities } },
      });
      await tx.store.deleteMany({ where: { id: { in: storeIds } } });
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('persists all five active roles and resolves their intended store boundaries on the server', async () => {
    const fixtures = await prisma.$transaction((tx) =>
      createJourneyFixtures(tx, authUserIds),
    );
    storeIds = Object.values(fixtures.stores).map((store) => store.id);
    expect(new Set(storeIds).size).toBe(2);
    expect(fixtures.stores.store1.code).toBe(
      `J1-${fixtures.runId.slice(0, 8)}`,
    );
    expect(fixtures.stores.store2.code).toBe(
      `J2-${fixtures.runId.slice(0, 8)}`,
    );

    const access = new StaffAccessService(prisma);
    const expected = {
      store1: {
        role: StaffRole.STORE_STAFF,
        storeIds: [fixtures.stores.store1.id],
      },
      store2: {
        role: StaffRole.STORE_STAFF,
        storeIds: [fixtures.stores.store2.id],
      },
      warehouse: { role: StaffRole.WAREHOUSE_STAFF, storeIds: [] },
      admin: { role: StaffRole.ADMIN, storeIds: [] },
      support: {
        role: StaffRole.SUPPORT_STAFF,
        storeIds: [fixtures.stores.store1.id],
      },
    };
    const verified = await Promise.all(
      (Object.keys(expected) as (keyof JourneyAuthUserIds)[]).map(
        async (account) => {
          const profile = fixtures.staff[account];
          expect(profile.authUserId).toBe(authUserIds[account]);
          expect(profile.isActive).toBe(true);
          expect(
            profile.assignments.map((assignment) => assignment.storeId),
          ).toEqual(expected[account].storeIds);
          expect(await access.resolve(authUserIds[account])).toEqual({
            staffId: profile.id,
            ...expected[account],
          });
          return profile.id;
        },
      ),
    );
    expect(new Set(verified).size).toBe(5);
  });

  it('cleans fixture data idempotently while preserving an unrelated store', async () => {
    const fixtures = await prisma.$transaction((tx) =>
      createJourneyFixtures(tx, authUserIds),
    );
    const manifest = toJourneyManifest(fixtures);
    storeIds = Object.values(fixtures.stores).map((store) => store.id);
    const unrelated = await prisma.store.create({
      data: {
        code: `U-${randomUUID().slice(0, 8)}`,
        name: 'Fictional unrelated test store',
      },
    });
    storeIds.push(unrelated.id);
    const device = await prisma.device.create({
      data: {
        serialNumber: `J-${randomUUID()}`,
        brand: 'Fictional',
        modelName: 'Journey',
        purchase: {
          create: {
            storeId: fixtures.stores.store1.id,
            purchasedOn: new Date('2026-12-01T00:00:00Z'),
            warrantyMonths: 12,
            claims: {
              create: {
                submittedById: fixtures.staff.store1.id,
                type: 'WARRANTY',
                description: 'Fictional cleanup test',
                history: {
                  create: {
                    actorId: fixtures.staff.store1.id,
                    claimVersion: 1,
                    action: 'CLAIM_SUBMITTED',
                    toStatus: 'SUBMITTED',
                    changes: {},
                  },
                },
                outboxEvents: {
                  create: {
                    eventType: 'claim.submitted',
                    payload: { storeId: fixtures.stores.store1.id },
                    deduplicationKey: `J-${randomUUID()}`,
                    occurredAt: new Date(),
                  },
                },
              },
            },
          },
        },
      },
    });
    await cleanupJourneyData(prisma, manifest);
    await cleanupJourneyData(prisma, manifest);
    expect(
      await prisma.device.findUnique({ where: { id: device.id } }),
    ).toBeNull();
    expect(
      await prisma.store.count({
        where: {
          id: { in: [fixtures.stores.store1.id, fixtures.stores.store2.id] },
        },
      }),
    ).toBe(0);
    expect(
      await prisma.staffProfile.count({
        where: { authUserId: { in: Object.values(authUserIds) } },
      }),
    ).toBe(0);
    expect(
      await prisma.store.findUnique({ where: { id: unrelated.id } }),
    ).toEqual(unrelated);
  });

  it('refuses a manifest redirected to an unrelated store before removing any fixtures', async () => {
    const fixtures = await prisma.$transaction((tx) =>
      createJourneyFixtures(tx, authUserIds),
    );
    const manifest = toJourneyManifest(fixtures);
    storeIds = Object.values(fixtures.stores).map((store) => store.id);
    const unrelated = await prisma.store.create({
      data: {
        code: `U-${randomUUID().slice(0, 8)}`,
        name: 'Fictional unrelated store',
      },
    });
    storeIds.push(unrelated.id);
    manifest.stores.store1.id = unrelated.id;
    await expect(cleanupJourneyData(prisma, manifest)).rejects.toThrow(
      'ownership check failed',
    );
    expect(
      await prisma.store.findUnique({ where: { id: unrelated.id } }),
    ).toEqual(unrelated);
    expect(
      await prisma.staffProfile.count({
        where: { authUserId: { in: Object.values(authUserIds) } },
      }),
    ).toBe(5);
  });

  it('rolls back stores and earlier staff when the final profile has a duplicate Auth identity', async () => {
    const storesBefore = await prisma.store.count();
    await expect(
      prisma.$transaction((tx) =>
        createJourneyFixtures(tx, {
          ...authUserIds,
          support: authUserIds.admin,
        }),
      ),
    ).rejects.toMatchObject({ code: 'P2002' });
    expect(await prisma.store.count()).toBe(storesBefore);
    expect(
      await prisma.staffProfile.count({
        where: { authUserId: { in: Object.values(authUserIds) } },
      }),
    ).toBe(0);
  });

  it('leaves rollback under caller control after successful fixture creation', async () => {
    const rollback = new Error('Fictional journey setup rollback');
    await expect(
      prisma.$transaction(async (tx) => {
        const fixtures = await createJourneyFixtures(tx, authUserIds);
        storeIds = Object.values(fixtures.stores).map((store) => store.id);
        expect(await tx.store.count({ where: { id: { in: storeIds } } })).toBe(
          2,
        );
        throw rollback;
      }),
    ).rejects.toBe(rollback);
    expect(await prisma.store.count({ where: { id: { in: storeIds } } })).toBe(
      0,
    );
    expect(
      await prisma.staffProfile.count({
        where: { authUserId: { in: Object.values(authUserIds) } },
      }),
    ).toBe(0);
  });
});
