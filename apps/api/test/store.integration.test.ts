import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { seedStores } from '../src/database/seed-stores.js';
import { loadTestDatabaseUrl } from './helpers/test-database.js';

describe('Store database behaviour', () => {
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

  it('seeds fictional stores without duplicates or changed IDs', async () => {
    await prisma.store.deleteMany();

    await seedStores(prisma);
    const firstRun = await prisma.store.findMany({
      select: { id: true, code: true, name: true },
      orderBy: { code: 'asc' },
    });

    expect(firstRun).toMatchObject([
      { code: 'KL001', name: 'DeviceCare Demo Central' },
      { code: 'PG001', name: 'DeviceCare Demo North' },
    ]);

    await seedStores(prisma);
    const secondRun = await prisma.store.findMany({
      select: { id: true, code: true, name: true },
      orderBy: { code: 'asc' },
    });

    expect(secondRun).toEqual(firstRun);
  });

  it('rejects duplicate store codes', async () => {
    await prisma.store.deleteMany();

    await prisma.store.create({
      data: {
        code: 'TEST001',
        name: 'Fictional Test Store A',
      },
    });

    await expect(
      prisma.store.create({
        data: {
          code: 'TEST001',
          name: 'Fictional Test Store B',
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });

    expect(await prisma.store.count({ where: { code: 'TEST001' } })).toBe(1);
  });
});
