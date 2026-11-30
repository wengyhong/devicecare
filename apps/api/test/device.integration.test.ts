import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from '@jest/globals';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { loadTestDatabaseUrl } from './helpers/test-database.js';

describe('Device database behaviour', () => {
  let prisma: PrismaClient;

  const device = {
    serialNumber: 'DEMO-SERIAL-001',
    brand: 'Fictional Devices',
    modelName: 'Demo One',
  };

  beforeAll(async () => {
    const databaseUrl = loadTestDatabaseUrl();

    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: databaseUrl }),
    });

    await prisma.$connect();
  });

  beforeEach(async () => {
    await prisma.device.deleteMany();
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('persists and retrieves a device by its unique serial number', async () => {
    const created = await prisma.device.create({ data: device });

    const stored = await prisma.device.findUnique({
      where: { serialNumber: device.serialNumber },
    });

    expect(stored).toEqual(created);
    expect(stored).toMatchObject(device);
    expect(created.id).toEqual(expect.any(String));
    expect(created.createdAt).toBeInstanceOf(Date);
    expect(created.updatedAt).toBeInstanceOf(Date);
  });

  it('rejects duplicate serial numbers without changing the original device', async () => {
    const original = await prisma.device.create({ data: device });

    await expect(
      prisma.device.create({
        data: { ...device, modelName: 'Demo Two' },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });

    expect(await prisma.device.count()).toBe(1);
    expect(
      await prisma.device.findUnique({
        where: { serialNumber: device.serialNumber },
      }),
    ).toEqual(original);
  });

  it('allows different serial numbers for devices of the same brand and model', async () => {
    const first = await prisma.device.create({ data: device });
    const second = await prisma.device.create({
      data: { ...device, serialNumber: 'DEMO-SERIAL-002' },
    });

    expect(second.id).not.toBe(first.id);
    expect(
      await prisma.device.findMany({
        select: { serialNumber: true, brand: true, modelName: true },
        orderBy: { serialNumber: 'asc' },
      }),
    ).toEqual([device, { ...device, serialNumber: 'DEMO-SERIAL-002' }]);
  });
});
