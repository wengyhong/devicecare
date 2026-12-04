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
import { toPurchaseDate } from '../src/devices/purchase-date.js';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { loadTestDatabaseUrl } from './helpers/test-database.js';

describe('PurchaseRecord database behaviour', () => {
  let prisma: PrismaClient;
  let storeIds: string[] = [];
  let deviceIds: string[] = [];
  let data: {
    deviceId: string;
    storeId: string;
    purchasedOn: Date;
    warrantyMonths: number;
  };

  beforeAll(async () => {
    const databaseUrl = loadTestDatabaseUrl();

    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: databaseUrl }),
    });

    await prisma.$connect();
  });

  beforeEach(async () => {
    storeIds = [];
    deviceIds = [];

    const store = await prisma.store.create({
      data: {
        code: `T-${randomUUID().slice(0, 8)}`,
        name: 'Fictional Purchase Store',
      },
    });
    storeIds.push(store.id);

    const device = await prisma.device.create({
      data: {
        serialNumber: `DEMO-${randomUUID().toUpperCase()}`,
        brand: 'Fictional Devices',
        modelName: 'Purchase Demo One',
      },
    });
    deviceIds.push(device.id);

    data = {
      deviceId: device.id,
      storeId: store.id,
      purchasedOn: new Date('2026-11-27T00:00:00.000Z'),
      warrantyMonths: 12,
    };
  });

  afterEach(async () => {
    if (!prisma) return;

    await prisma.purchaseRecord.deleteMany({
      where: {
        OR: [{ storeId: { in: storeIds } }, { deviceId: { in: deviceIds } }],
      },
    });
    await prisma.device.deleteMany({ where: { id: { in: deviceIds } } });
    await prisma.store.deleteMany({ where: { id: { in: storeIds } } });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it.each(['2026-11-27', '2024-02-29', '2026-01-31', '2026-12-31'])(
    'preserves purchase calendar date %s when stored and retrieved',
    async (date) => {
      const purchase = await prisma.purchaseRecord.create({
        data: { ...data, purchasedOn: toPurchaseDate(date) },
      });

      const stored = await prisma.purchaseRecord.findUnique({
        where: { id: purchase.id },
      });

      expect(stored?.purchasedOn.toISOString()).toBe(`${date}T00:00:00.000Z`);
      expect(stored).toMatchObject({
        deviceId: data.deviceId,
        storeId: data.storeId,
        warrantyMonths: 12,
      });
    },
  );

  it('accepts the minimum positive warranty duration of one month', async () => {
    const purchase = await prisma.purchaseRecord.create({
      data: { ...data, warrantyMonths: 1 },
    });

    expect(
      await prisma.purchaseRecord.findUnique({ where: { id: purchase.id } }),
    ).toMatchObject({ warrantyMonths: 1 });
  });

  it.each([0, -1])(
    'rejects warrantyMonths=%i on inserts and updates',
    async (warrantyMonths) => {
      await expect(
        prisma.purchaseRecord.create({ data: { ...data, warrantyMonths } }),
      ).rejects.toThrow();

      expect(
        await prisma.purchaseRecord.count({
          where: { deviceId: data.deviceId },
        }),
      ).toBe(0);

      const original = await prisma.purchaseRecord.create({ data });

      await expect(
        prisma.purchaseRecord.update({
          where: { id: original.id },
          data: { warrantyMonths },
        }),
      ).rejects.toThrow();

      expect(
        await prisma.purchaseRecord.findUnique({ where: { id: original.id } }),
      ).toEqual(original);
    },
  );

  it('rejects a second purchase for the same device at a different store', async () => {
    const original = await prisma.purchaseRecord.create({ data });
    const anotherStore = await prisma.store.create({
      data: {
        code: `T-${randomUUID().slice(0, 8)}`,
        name: 'Fictional Alternative Purchase Store',
      },
    });
    storeIds.push(anotherStore.id);

    await expect(
      prisma.purchaseRecord.create({
        data: { ...data, storeId: anotherStore.id, warrantyMonths: 24 },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });

    expect(
      await prisma.purchaseRecord.count({ where: { deviceId: data.deviceId } }),
    ).toBe(1);
    expect(
      await prisma.purchaseRecord.findUnique({ where: { id: original.id } }),
    ).toEqual(original);
  });

  it.each(['deviceId', 'storeId'] as const)(
    'rejects a purchase referencing a nonexistent %s',
    async (missingField) => {
      await expect(
        prisma.purchaseRecord.create({
          data: { ...data, [missingField]: randomUUID() },
        }),
      ).rejects.toMatchObject({ code: 'P2003' });

      expect(
        await prisma.purchaseRecord.count({
          where: {
            OR: [{ deviceId: data.deviceId }, { storeId: data.storeId }],
          },
        }),
      ).toBe(0);
    },
  );

  it.each(['device', 'store'] as const)(
    'prevents deleting a %s referenced by a purchase',
    async (parent) => {
      const purchase = await prisma.purchaseRecord.create({ data });
      const deletion =
        parent === 'device'
          ? prisma.device.delete({ where: { id: data.deviceId } })
          : prisma.store.delete({ where: { id: data.storeId } });

      await expect(deletion).rejects.toMatchObject({ code: 'P2003' });

      expect(
        await prisma.purchaseRecord.findUnique({ where: { id: purchase.id } }),
      ).toEqual(purchase);
    },
  );

  it('allows one store to have purchases for multiple different devices', async () => {
    const secondDevice = await prisma.device.create({
      data: {
        serialNumber: `DEMO-${randomUUID().toUpperCase()}`,
        brand: 'Fictional Devices',
        modelName: 'Purchase Demo Two',
      },
    });
    deviceIds.push(secondDevice.id);

    await prisma.purchaseRecord.create({ data });
    await prisma.purchaseRecord.create({
      data: { ...data, deviceId: secondDevice.id },
    });

    const store = await prisma.store.findUnique({
      where: { id: data.storeId },
      include: { purchases: { include: { device: true } } },
    });

    expect(store?.purchases).toHaveLength(2);
    expect(store?.purchases.map((purchase) => purchase.device.id)).toEqual(
      expect.arrayContaining([data.deviceId, secondDevice.id]),
    );
  });
});
