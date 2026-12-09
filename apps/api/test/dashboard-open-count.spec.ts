import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { DashboardService } from '../src/dashboard/dashboard.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

describe('Dashboard open-claim count client handling', () => {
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
    transactionCount.mockReset().mockResolvedValue(5);
  });

  it.each([0, 7])(
    'returns a database count of %i using the default client',
    async (value) => {
      count.mockResolvedValue(value);
      await expect(service.countOpenClaims(staff)).resolves.toBe(value);
      expect(count).toHaveBeenCalledTimes(1);
    },
  );

  it.each([false, true])(
    'rejects an unknown role before any query; transaction supplied: %s',
    async (useTransaction) => {
      await expect(
        service.countOpenClaims(
          { ...staff, role: 'UNKNOWN' as StaffRole },
          useTransaction ? tx : undefined,
        ),
      ).rejects.toMatchObject({ status: 403 });
      expect(count).not.toHaveBeenCalled();
      expect(transactionCount).not.toHaveBeenCalled();
    },
  );

  it('propagates database failure rather than reporting a zero count', async () => {
    const failure = new Error('Fictional database count failure');
    count.mockRejectedValue(failure);
    await expect(service.countOpenClaims(staff)).rejects.toBe(failure);
    expect(count).toHaveBeenCalledTimes(1);
  });

  it('uses the supplied transaction without consulting the default client', async () => {
    await expect(service.countOpenClaims(staff, tx)).resolves.toBe(5);
    expect(transactionCount).toHaveBeenCalledTimes(1);
    expect(count).not.toHaveBeenCalled();
  });

  it('propagates transaction errors without retrying through the default client', async () => {
    const failure = new Error('Fictional transaction count failure');
    transactionCount.mockRejectedValue(failure);
    await expect(service.countOpenClaims(staff, tx)).rejects.toBe(failure);
    expect(transactionCount).toHaveBeenCalledTimes(1);
    expect(count).not.toHaveBeenCalled();
  });

  it('waits for the count result before resolving', async () => {
    let release!: (value: number) => void;
    count.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    let settled = false;
    const pending = service.countOpenClaims(staff).then((value) => {
      settled = true;
      return value;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    release(4);
    await expect(pending).resolves.toBe(4);
  });
});
