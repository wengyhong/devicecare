import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { loadTestDatabaseUrl } from './helpers/test-database.js';

describe('StaffProfile database behaviour', () => {
  let prisma: PrismaClient;

  beforeAll(async () => {
    const databaseUrl = loadTestDatabaseUrl();

    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: databaseUrl }),
    });

    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('rejects two profiles linked to the same Auth identity', async () => {
    await prisma.staffProfile.deleteMany();

    const authUserId = randomUUID();

    await prisma.staffProfile.create({
      data: { authUserId, displayName: 'Fictional Staff A' },
    });

    await expect(
      prisma.staffProfile.create({
        data: { authUserId, displayName: 'Fictional Staff B' },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });

    expect(await prisma.staffProfile.count({ where: { authUserId } })).toBe(1);
  });

  it('rejects duplicate staff-to-store assignments', async () => {
    const staff = await prisma.staffProfile.create({
      data: {
        authUserId: randomUUID(),
        displayName: 'Fictional Assigned Staff',
      },
    });

    const store = await prisma.store.create({
      data: {
        code: `T-${randomUUID().slice(0, 8)}`,
        name: 'Fictional Assignment Store',
      },
    });

    const assignment = {
      staffProfileId: staff.id,
      storeId: store.id,
    };

    try {
      await prisma.staffStoreAssignment.create({ data: assignment });

      await expect(
        prisma.staffStoreAssignment.create({ data: assignment }),
      ).rejects.toMatchObject({ code: 'P2002' });

      expect(
        await prisma.staffStoreAssignment.count({ where: assignment }),
      ).toBe(1);
    } finally {
      await prisma.staffStoreAssignment.deleteMany({ where: assignment });
      await prisma.staffProfile.delete({ where: { id: staff.id } });
      await prisma.store.delete({ where: { id: store.id } });
    }
  });

  it.each(['staff', 'store'] as const)(
    'prevents deleting an assigned %s',
    async (parent) => {
      const staff = await prisma.staffProfile.create({
        data: {
          authUserId: randomUUID(),
          displayName: 'Fictional Restricted Deletion Staff',
        },
      });

      const store = await prisma.store.create({
        data: {
          code: `T-${randomUUID().slice(0, 8)}`,
          name: 'Fictional Restricted Deletion Store',
        },
      });

      const assignment = {
        staffProfileId: staff.id,
        storeId: store.id,
      };

      try {
        await prisma.staffStoreAssignment.create({ data: assignment });

        const deletion =
          parent === 'staff'
            ? prisma.staffProfile.delete({ where: { id: staff.id } })
            : prisma.store.delete({ where: { id: store.id } });

        await expect(deletion).rejects.toMatchObject({ code: 'P2003' });

        expect(
          await prisma.staffStoreAssignment.count({ where: assignment }),
        ).toBe(1);
      } finally {
        await prisma.staffStoreAssignment.deleteMany({ where: assignment });
        await prisma.staffProfile.delete({ where: { id: staff.id } });
        await prisma.store.delete({ where: { id: store.id } });
      }
    },
  );

  it.each(['staffProfileId', 'storeId'] as const)(
    'rejects an assignment with a nonexistent %s',
    async (missingField) => {
      const staff = await prisma.staffProfile.create({
        data: {
          authUserId: randomUUID(),
          displayName: 'Fictional Foreign Key Staff',
        },
      });

      const store = await prisma.store.create({
        data: {
          code: `T-${randomUUID().slice(0, 8)}`,
          name: 'Fictional Foreign Key Store',
        },
      });

      const assignment = {
        staffProfileId: staff.id,
        storeId: store.id,
        [missingField]: randomUUID(),
      };

      try {
        await expect(
          prisma.staffStoreAssignment.create({ data: assignment }),
        ).rejects.toMatchObject({ code: 'P2003' });

        expect(
          await prisma.staffStoreAssignment.count({ where: assignment }),
        ).toBe(0);
      } finally {
        await prisma.staffStoreAssignment.deleteMany({ where: assignment });
        await prisma.staffProfile.delete({ where: { id: staff.id } });
        await prisma.store.delete({ where: { id: store.id } });
      }
    },
  );
});
