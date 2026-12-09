import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { DashboardService } from '../src/dashboard/dashboard.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

describe('Dashboard purchase-count client handling', () => {
  const groupBy = jest.fn<(query: unknown) => Promise<unknown[]>>();
  const transactionGroup = jest.fn<(query: unknown) => Promise<unknown[]>>();
  const service = new DashboardService(
    { claim: { groupBy } } as unknown as PrismaService,
    48,
  );
  const tx = {
    claim: { groupBy: transactionGroup },
  } as unknown as Prisma.TransactionClient;
  const staff = {
    staffId: 'fictional-staff',
    role: StaffRole.ADMIN,
    storeIds: [],
  };

  beforeEach(() => {
    groupBy.mockReset().mockResolvedValue([]);
    transactionGroup.mockReset().mockResolvedValue([]);
  });

  it.each([false, true])(
    'rejects unknown roles before grouping; transaction supplied: %s',
    async (useTransaction) => {
      await expect(
        service.countClaimsByPurchase(
          { ...staff, role: 'UNKNOWN' as StaffRole },
          useTransaction ? tx : undefined,
        ),
      ).rejects.toMatchObject({ status: 403 });
      expect(groupBy).not.toHaveBeenCalled();
      expect(transactionGroup).not.toHaveBeenCalled();
    },
  );

  it('propagates database failure rather than reporting no claims', async () => {
    const failure = new Error('Fictional purchase grouping failure');
    groupBy.mockRejectedValue(failure);
    await expect(service.countClaimsByPurchase(staff)).rejects.toBe(failure);
  });

  it('returns groups from the supplied transaction without consulting the default client', async () => {
    const groups = [
      { purchaseRecordId: 'fictional-purchase', _count: { _all: 3 } },
    ];
    transactionGroup.mockResolvedValue(groups);
    await expect(service.countClaimsByPurchase(staff, tx)).resolves.toEqual(
      groups,
    );
    expect(groupBy).not.toHaveBeenCalled();
  });

  it('propagates transaction failure without falling back to the default client', async () => {
    const failure = new Error('Fictional transaction grouping failure');
    transactionGroup.mockRejectedValue(failure);
    await expect(service.countClaimsByPurchase(staff, tx)).rejects.toBe(
      failure,
    );
    expect(groupBy).not.toHaveBeenCalled();
  });
});
