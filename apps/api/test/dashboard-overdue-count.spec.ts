import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { DashboardService } from '../src/dashboard/dashboard.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

describe('Dashboard overdue-count client handling', () => {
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
  const now = new Date('2026-12-09T12:00:00Z');

  beforeEach(() => {
    count.mockReset().mockResolvedValue(0);
    transactionCount.mockReset().mockResolvedValue(3);
  });

  it.each([false, true])(
    'rejects an unknown role before querying; transaction supplied: %s',
    async (useTransaction) => {
      await expect(
        service.countOverdueAssessments(
          { ...staff, role: 'UNKNOWN' as StaffRole },
          now,
          useTransaction ? tx : undefined,
        ),
      ).rejects.toMatchObject({ status: 403 });
      expect(count).not.toHaveBeenCalled();
      expect(transactionCount).not.toHaveBeenCalled();
    },
  );

  it('propagates database failure instead of reporting no overdue assessments', async () => {
    const failure = new Error('Fictional overdue count failure');
    count.mockRejectedValue(failure);
    await expect(service.countOverdueAssessments(staff, now)).rejects.toBe(
      failure,
    );
    expect(count).toHaveBeenCalledTimes(1);
  });

  it('returns transaction results without consulting the default client', async () => {
    await expect(service.countOverdueAssessments(staff, now, tx)).resolves.toBe(
      3,
    );
    expect(transactionCount).toHaveBeenCalledTimes(1);
    expect(count).not.toHaveBeenCalled();
  });

  it('propagates transaction failure without retrying outside the transaction', async () => {
    const failure = new Error('Fictional overdue transaction failure');
    transactionCount.mockRejectedValue(failure);
    await expect(service.countOverdueAssessments(staff, now, tx)).rejects.toBe(
      failure,
    );
    expect(transactionCount).toHaveBeenCalledTimes(1);
    expect(count).not.toHaveBeenCalled();
  });
});
