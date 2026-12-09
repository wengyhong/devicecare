import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { DashboardService } from '../src/dashboard/dashboard.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

describe('Dashboard work-queue client handling', () => {
  const findMany = jest.fn<(query: unknown) => Promise<never[]>>();
  const transactionFind = jest.fn<(query: unknown) => Promise<never[]>>();
  const service = new DashboardService(
    { claim: { findMany } } as unknown as PrismaService,
    48,
  );
  const tx = {
    claim: { findMany: transactionFind },
  } as unknown as Prisma.TransactionClient;
  const staff = {
    staffId: 'fictional-staff',
    role: StaffRole.ADMIN,
    storeIds: [],
  };

  beforeEach(() => {
    findMany.mockReset().mockResolvedValue([]);
    transactionFind.mockReset().mockResolvedValue([]);
  });

  it.each([false, true])(
    'rejects unknown roles before querying; transaction supplied: %s',
    async (useTransaction) => {
      await expect(
        service.findWorkQueue(
          { ...staff, role: 'UNKNOWN' as StaffRole },
          useTransaction ? tx : undefined,
        ),
      ).rejects.toMatchObject({ status: 403 });
      expect(findMany).not.toHaveBeenCalled();
      expect(transactionFind).not.toHaveBeenCalled();
    },
  );

  it('propagates database failure rather than returning an empty queue', async () => {
    const failure = new Error('Fictional queue query failure');
    findMany.mockRejectedValue(failure);
    await expect(service.findWorkQueue(staff)).rejects.toBe(failure);
  });

  it('uses a supplied transaction without consulting the default client', async () => {
    await expect(service.findWorkQueue(staff, tx)).resolves.toEqual([]);
    expect(transactionFind).toHaveBeenCalledTimes(1);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('propagates transaction failure without querying outside the transaction', async () => {
    const failure = new Error('Fictional transaction queue failure');
    transactionFind.mockRejectedValue(failure);
    await expect(service.findWorkQueue(staff, tx)).rejects.toBe(failure);
    expect(transactionFind).toHaveBeenCalledTimes(1);
    expect(findMany).not.toHaveBeenCalled();
  });
});

describe('Dashboard work-queue total client handling', () => {
  const count = jest.fn<(query: unknown) => Promise<number>>();
  const transactionCount = jest.fn<(query: unknown) => Promise<number>>();
  const service = new DashboardService(
    { claim: { count } } as unknown as PrismaService,
    48,
  );
  const tx = {
    claim: { count: transactionCount },
  } as unknown as Prisma.TransactionClient;
  const staff = {
    staffId: 'fictional-staff',
    role: StaffRole.ADMIN,
    storeIds: [],
  };

  beforeEach(() => {
    count.mockReset().mockResolvedValue(0);
    transactionCount.mockReset().mockResolvedValue(15);
  });

  it.each([false, true])(
    'rejects unknown roles before counting; transaction supplied: %s',
    async (useTransaction) => {
      await expect(
        service.countWorkQueue(
          { ...staff, role: 'UNKNOWN' as StaffRole },
          useTransaction ? tx : undefined,
        ),
      ).rejects.toMatchObject({ status: 403 });
      expect(count).not.toHaveBeenCalled();
      expect(transactionCount).not.toHaveBeenCalled();
    },
  );

  it('propagates database failure rather than reporting zero work', async () => {
    const failure = new Error('Fictional queue-count failure');
    count.mockRejectedValue(failure);
    await expect(service.countWorkQueue(staff)).rejects.toBe(failure);
  });

  it('uses the supplied transaction and preserves its total', async () => {
    await expect(service.countWorkQueue(staff, tx)).resolves.toBe(15);
    expect(transactionCount).toHaveBeenCalledTimes(1);
    expect(count).not.toHaveBeenCalled();
  });

  it('propagates transaction failure without falling back to the default client', async () => {
    const failure = new Error('Fictional transaction queue-count failure');
    transactionCount.mockRejectedValue(failure);
    await expect(service.countWorkQueue(staff, tx)).rejects.toBe(failure);
    expect(count).not.toHaveBeenCalled();
  });
});
