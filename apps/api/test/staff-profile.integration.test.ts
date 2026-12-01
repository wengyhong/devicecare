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
import { PrismaPg } from '@prisma/adapter-pg';
import { seedDemoStaff } from '../src/database/seed-demo-staff.js';
import { seedDemoStaffStore } from '../src/database/seed-demo-staff-store.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { StaffRole } from '../src/generated/prisma/enums.js';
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

  describe('Demo staff provisioning', () => {
    it('creates one active store-staff profile and returns it on repeated runs', async () => {
      const authUserId = randomUUID();

      try {
        const first = await seedDemoStaff(prisma, authUserId);
        const second = await seedDemoStaff(prisma, authUserId);

        expect(first).toMatchObject({
          authUserId,
          displayName: 'Fictional Store Staff',
          role: StaffRole.STORE_STAFF,
          isActive: true,
        });
        expect(second).toEqual(first);
        expect(await prisma.staffProfile.count({ where: { authUserId } })).toBe(
          1,
        );
        expect(
          await prisma.staffProfile.findUnique({ where: { authUserId } }),
        ).toEqual(first);
        expect(
          await prisma.staffStoreAssignment.count({
            where: { staffProfileId: first.id },
          }),
        ).toBe(0);
      } finally {
        await prisma.staffProfile.deleteMany({ where: { authUserId } });
      }
    });

    it.each(Object.values(StaffRole))(
      'preserves an existing inactive %s profile without changing its identity or name',
      async (role) => {
        const authUserId = randomUUID();

        try {
          const existing = await prisma.staffProfile.create({
            data: {
              authUserId,
              displayName: 'Fictional Previously Configured Staff',
              role,
              isActive: false,
            },
          });

          expect(await seedDemoStaff(prisma, authUserId)).toEqual(existing);
          expect(
            await prisma.staffProfile.findUnique({ where: { authUserId } }),
          ).toEqual(existing);
          expect(
            await prisma.staffProfile.count({ where: { authUserId } }),
          ).toBe(1);
        } finally {
          await prisma.staffProfile.deleteMany({ where: { authUserId } });
        }
      },
    );

    it('preserves existing store assignments when provisioning is repeated', async () => {
      const authUserId = randomUUID();
      const store = await prisma.store.create({
        data: {
          code: `T-${randomUUID().slice(0, 8)}`,
          name: 'Fictional Existing Demo Assignment Store',
        },
      });

      try {
        const staff = await seedDemoStaff(prisma, authUserId);
        const assignment = await prisma.staffStoreAssignment.create({
          data: { staffProfileId: staff.id, storeId: store.id },
        });

        expect(await seedDemoStaff(prisma, authUserId)).toEqual(staff);
        expect(
          await prisma.staffStoreAssignment.findMany({
            where: { staffProfileId: staff.id },
          }),
        ).toEqual([assignment]);
      } finally {
        await prisma.staffStoreAssignment.deleteMany({
          where: { storeId: store.id },
        });
        await prisma.staffProfile.deleteMany({ where: { authUserId } });
        await prisma.store.delete({ where: { id: store.id } });
      }
    });
  });

  describe('Demo staff store assignment', () => {
    let staffId: string;
    let authUserId: string;
    let storeId: string;
    let otherStoreId: string;
    let storeCode: string;
    let otherStoreCode: string;

    beforeEach(async () => {
      staffId = randomUUID();
      authUserId = randomUUID();
      storeId = randomUUID();
      otherStoreId = randomUUID();
      storeCode = `T-${randomUUID().slice(0, 8)}`;
      otherStoreCode = `T-${randomUUID().slice(0, 8)}`;

      await prisma.staffProfile.create({
        data: {
          id: staffId,
          authUserId,
          displayName: 'Fictional Assignment Provisioning Staff',
          role: StaffRole.SUPPORT_STAFF,
          isActive: false,
        },
      });
      await prisma.store.createMany({
        data: [
          { id: storeId, code: storeCode, name: 'Fictional Demo Target Store' },
          {
            id: otherStoreId,
            code: otherStoreCode,
            name: 'Fictional Other Store',
          },
        ],
      });
    });

    afterEach(async () => {
      await prisma.staffStoreAssignment.deleteMany({
        where: { staffProfileId: staffId },
      });
      await prisma.staffProfile.deleteMany({ where: { id: staffId } });
      await prisma.store.deleteMany({
        where: { id: { in: [storeId, otherStoreId] } },
      });
    });

    it('uses the Auth identity and store code to create one repeatable assignment without changing permissions', async () => {
      const originalStaff = await prisma.staffProfile.findUniqueOrThrow({
        where: { id: staffId },
      });
      const first = await seedDemoStaffStore(prisma, authUserId, storeCode);
      const second = await seedDemoStaffStore(prisma, authUserId, storeCode);

      expect(staffId).not.toBe(authUserId);
      expect(first).toMatchObject({ staffProfileId: staffId, storeId });
      expect(first.assignedAt).toBeInstanceOf(Date);
      expect(second).toEqual(first);
      expect(
        await prisma.staffStoreAssignment.count({
          where: { staffProfileId: staffId, storeId },
        }),
      ).toBe(1);
      expect(
        await prisma.staffProfile.findUniqueOrThrow({ where: { id: staffId } }),
      ).toEqual(originalStaff);
    });

    it('preserves the timestamp of an assignment that already exists', async () => {
      const existing = await prisma.staffStoreAssignment.create({
        data: {
          staffProfileId: staffId,
          storeId,
          assignedAt: new Date('2020-01-01T00:00:00.000Z'),
        },
      });

      expect(await seedDemoStaffStore(prisma, authUserId, storeCode)).toEqual(
        existing,
      );
      expect(
        await prisma.staffStoreAssignment.findMany({
          where: { staffProfileId: staffId },
        }),
      ).toEqual([existing]);
    });

    it('adds a store without removing an existing assignment', async () => {
      const original = await seedDemoStaffStore(
        prisma,
        authUserId,
        otherStoreCode,
      );
      const added = await seedDemoStaffStore(prisma, authUserId, storeCode);
      const assignments = await prisma.staffStoreAssignment.findMany({
        where: { staffProfileId: staffId },
      });

      expect(assignments).toHaveLength(2);
      expect(assignments).toEqual(expect.arrayContaining([original, added]));
    });

    it.each(['missing', 'staff-primary-key'] as const)(
      'rejects %s as an Auth identity without creating profiles or assignments',
      async (identity) => {
        const input = identity === 'missing' ? randomUUID() : staffId;

        await expect(
          seedDemoStaffStore(prisma, input, storeCode),
        ).rejects.toMatchObject({ code: 'P2025' });
        expect(
          await prisma.staffProfile.findUnique({
            where: { authUserId: input },
          }),
        ).toBeNull();
        expect(
          await prisma.staffStoreAssignment.count({
            where: { storeId: { in: [storeId, otherStoreId] } },
          }),
        ).toBe(0);
      },
    );

    it.each(['missing', 'store-primary-key'] as const)(
      'rejects %s as a store code without creating stores or assignments',
      async (code) => {
        const input =
          code === 'missing' ? `T-${randomUUID().slice(0, 8)}` : storeId;

        await expect(
          seedDemoStaffStore(prisma, authUserId, input),
        ).rejects.toMatchObject({ code: 'P2025' });
        expect(
          await prisma.store.findUnique({ where: { code: input } }),
        ).toBeNull();
        expect(
          await prisma.staffStoreAssignment.count({
            where: { staffProfileId: staffId },
          }),
        ).toBe(0);
      },
    );
  });

  it('rejects two profiles linked to the same Auth identity', async () => {
    await prisma.staffProfile.deleteMany();

    const authUserId = randomUUID();

    await prisma.staffProfile.create({
      data: {
        authUserId,
        displayName: 'Fictional Staff A',
        role: StaffRole.STORE_STAFF,
      },
    });

    await expect(
      prisma.staffProfile.create({
        data: {
          authUserId,
          displayName: 'Fictional Staff B',
          role: StaffRole.SUPPORT_STAFF,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });

    expect(await prisma.staffProfile.count({ where: { authUserId } })).toBe(1);
  });

  it('rejects duplicate staff-to-store assignments', async () => {
    const staff = await prisma.staffProfile.create({
      data: {
        authUserId: randomUUID(),
        displayName: 'Fictional Assigned Staff',
        role: StaffRole.STORE_STAFF,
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
          role: StaffRole.STORE_STAFF,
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
          role: StaffRole.STORE_STAFF,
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
  describe('Staff access fields', () => {
    let profileIds: string[] = [];

    beforeEach(() => {
      profileIds = [];
    });

    afterEach(async () => {
      if (!prisma) return;
      await prisma.staffProfile.deleteMany({
        where: { id: { in: profileIds } },
      });
    });

    it.each(Object.values(StaffRole))(
      'persists the explicit %s role and defaults the profile to inactive',
      async (role) => {
        const profile = await prisma.staffProfile.create({
          data: {
            authUserId: randomUUID(),
            displayName: 'Fictional Inactive Staff',
            role,
          },
        });
        profileIds.push(profile.id);

        expect(profile.isActive).toBe(false);
        expect(
          await prisma.staffProfile.findUnique({
            where: { authUserId: profile.authUserId },
          }),
        ).toMatchObject({
          id: profile.id,
          authUserId: profile.authUserId,
          role,
          isActive: false,
        });
      },
    );

    it('persists activation and deactivation without changing profile identity or role', async () => {
      const profile = await prisma.staffProfile.create({
        data: {
          authUserId: randomUUID(),
          displayName: 'Fictional Activation Staff',
          role: StaffRole.STORE_STAFF,
        },
      });
      profileIds.push(profile.id);

      await prisma.staffProfile.update({
        where: { id: profile.id },
        data: { isActive: true },
      });
      expect(
        await prisma.staffProfile.findUnique({ where: { id: profile.id } }),
      ).toMatchObject({
        id: profile.id,
        authUserId: profile.authUserId,
        role: StaffRole.STORE_STAFF,
        isActive: true,
      });

      await prisma.staffProfile.update({
        where: { id: profile.id },
        data: { isActive: false },
      });
      expect(
        await prisma.staffProfile.findUnique({ where: { id: profile.id } }),
      ).toMatchObject({
        id: profile.id,
        authUserId: profile.authUserId,
        role: StaffRole.STORE_STAFF,
        isActive: false,
      });
    });

    it('does not activate an inactive profile when its role changes to Admin', async () => {
      const profile = await prisma.staffProfile.create({
        data: {
          authUserId: randomUUID(),
          displayName: 'Fictional Role Change Staff',
          role: StaffRole.STORE_STAFF,
        },
      });
      profileIds.push(profile.id);

      await prisma.staffProfile.update({
        where: { id: profile.id },
        data: { role: StaffRole.ADMIN },
      });

      expect(
        await prisma.staffProfile.findUnique({ where: { id: profile.id } }),
      ).toMatchObject({
        id: profile.id,
        authUserId: profile.authUserId,
        role: StaffRole.ADMIN,
        isActive: false,
      });
    });

    // Raw inserts bypass TypeScript/Prisma input checks to verify DB constraints.
    it('requires an explicitly chosen role at the database level', async () => {
      const id = randomUUID();
      const authUserId = randomUUID();
      profileIds.push(id);

      await expect(prisma.$executeRaw`
        INSERT INTO "StaffProfile" ("id", "authUserId", "displayName")
        VALUES (${id}::uuid, ${authUserId}::uuid, ${'Fictional Missing Role Staff'})
      `).rejects.toThrow();

      expect(
        await prisma.staffProfile.findUnique({ where: { authUserId } }),
      ).toBeNull();
    });

    it('rejects unknown application roles at the database level', async () => {
      const id = randomUUID();
      const authUserId = randomUUID();
      profileIds.push(id);

      await expect(prisma.$executeRaw`
        INSERT INTO "StaffProfile" ("id", "authUserId", "displayName", "role")
        VALUES (
          ${id}::uuid, ${authUserId}::uuid, ${'Fictional Unknown Role Staff'},
          ${'UNKNOWN_ROLE'}::"StaffRole"
        )
      `).rejects.toThrow();

      expect(
        await prisma.staffProfile.findUnique({ where: { authUserId } }),
      ).toBeNull();
    });

    it('rejects a null activation state at the database level', async () => {
      const id = randomUUID();
      const authUserId = randomUUID();
      profileIds.push(id);

      await expect(prisma.$executeRaw`
        INSERT INTO "StaffProfile" ("id", "authUserId", "displayName", "role", "isActive")
        VALUES (
          ${id}::uuid, ${authUserId}::uuid, ${'Fictional Null Activation Staff'},
          ${StaffRole.STORE_STAFF}::"StaffRole", NULL
        )
      `).rejects.toThrow();

      expect(
        await prisma.staffProfile.findUnique({ where: { authUserId } }),
      ).toBeNull();
    });
  });
});
