import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { DashboardService } from '../src/dashboard/dashboard.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

describe('Dashboard resolution timestamp client handling', () => {
  const findMany = jest.fn<(query: unknown) => Promise<unknown[]>>();
  const transactionFind = jest.fn<(query: unknown) => Promise<unknown[]>>();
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
        service.findResolvedClaimTimes(
          { ...staff, role: 'UNKNOWN' as StaffRole },
          useTransaction ? tx : undefined,
        ),
      ).rejects.toMatchObject({ status: 403 });
      expect(findMany).not.toHaveBeenCalled();
      expect(transactionFind).not.toHaveBeenCalled();
    },
  );

  it('propagates database failure instead of reporting no resolved claims', async () => {
    const failure = new Error('Fictional resolution query failure');
    findMany.mockRejectedValue(failure);
    await expect(service.findResolvedClaimTimes(staff)).rejects.toBe(failure);
  });

  it('uses the supplied transaction without consulting the default client', async () => {
    const rows = [
      {
        createdAt: new Date('2026-12-08T00:00:00Z'),
        resolvedAt: new Date('2026-12-09T00:00:00Z'),
      },
    ];
    transactionFind.mockResolvedValue(rows);
    await expect(service.findResolvedClaimTimes(staff, tx)).resolves.toEqual(
      rows,
    );
    expect(findMany).not.toHaveBeenCalled();
  });

  it('propagates transaction failure without falling back to the default client', async () => {
    const failure = new Error('Fictional transaction resolution query failure');
    transactionFind.mockRejectedValue(failure);
    await expect(service.findResolvedClaimTimes(staff, tx)).rejects.toBe(
      failure,
    );
    expect(findMany).not.toHaveBeenCalled();
  });
});
