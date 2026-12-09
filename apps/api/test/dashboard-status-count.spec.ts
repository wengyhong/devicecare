import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { DashboardService } from '../src/dashboard/dashboard.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import { ClaimStatus, StaffRole } from '../src/generated/prisma/enums.js';

describe('Dashboard status-count results and clients', () => {
  type Group = { status: ClaimStatus; _count: { _all: number } };
  const groupBy = jest.fn<(query: unknown) => Promise<Group[]>>();
  const transactionGroupBy = jest.fn<(query: unknown) => Promise<Group[]>>();
  const service = new DashboardService(
    { claim: { groupBy } } as unknown as PrismaService,
    48,
  );
  const tx = {
    claim: { groupBy: transactionGroupBy },
  } as unknown as Prisma.TransactionClient;
  const staff = {
    staffId: 'fictional-staff',
    role: StaffRole.ADMIN,
    storeIds: [],
  };
  const empty = {
    SUBMITTED: 0,
    ASSESSMENT: 0,
    DECISION_PENDING: 0,
    ACTION_IN_PROGRESS: 0,
    RESOLVED: 0,
  };

  beforeEach(() => {
    groupBy.mockReset().mockResolvedValue([]);
    transactionGroupBy
      .mockReset()
      .mockResolvedValue([
        { status: ClaimStatus.RESOLVED, _count: { _all: 3 } },
      ]);
  });

  it('returns all five zero counts when the database has no matching groups', async () => {
    await expect(service.countClaimsByStatus(staff)).resolves.toEqual(empty);
  });

  it('maps sparse groups regardless of result order and includes resolved claims', async () => {
    groupBy.mockResolvedValue([
      { status: ClaimStatus.RESOLVED, _count: { _all: 3 } },
      { status: ClaimStatus.SUBMITTED, _count: { _all: 2 } },
    ]);
    await expect(service.countClaimsByStatus(staff)).resolves.toEqual({
      ...empty,
      SUBMITTED: 2,
      RESOLVED: 3,
    });
  });

  it('creates independent count objects for separate requests', async () => {
    const first = await service.countClaimsByStatus(staff);
    first.SUBMITTED = 100;
    await expect(service.countClaimsByStatus(staff)).resolves.toEqual(empty);
  });

  it.each([false, true])(
    'rejects unknown roles before querying; transaction supplied: %s',
    async (useTransaction) => {
      await expect(
        service.countClaimsByStatus(
          { ...staff, role: 'UNKNOWN' as StaffRole },
          useTransaction ? tx : undefined,
        ),
      ).rejects.toMatchObject({ status: 403 });
      expect(groupBy).not.toHaveBeenCalled();
      expect(transactionGroupBy).not.toHaveBeenCalled();
    },
  );

  it('propagates database failure instead of returning misleading zero counts', async () => {
    const failure = new Error('Fictional grouping failure');
    groupBy.mockRejectedValue(failure);
    await expect(service.countClaimsByStatus(staff)).rejects.toBe(failure);
  });

  it('uses transaction results without consulting the default client', async () => {
    await expect(service.countClaimsByStatus(staff, tx)).resolves.toEqual({
      ...empty,
      RESOLVED: 3,
    });
    expect(transactionGroupBy).toHaveBeenCalledTimes(1);
    expect(groupBy).not.toHaveBeenCalled();
  });

  it('does not fall back to the default client after a transaction failure', async () => {
    const failure = new Error('Fictional transaction grouping failure');
    transactionGroupBy.mockRejectedValue(failure);
    await expect(service.countClaimsByStatus(staff, tx)).rejects.toBe(failure);
    expect(transactionGroupBy).toHaveBeenCalledTimes(1);
    expect(groupBy).not.toHaveBeenCalled();
  });
});
