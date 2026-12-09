import 'reflect-metadata';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { DashboardService } from '../src/dashboard/dashboard.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

describe('Dashboard store-count aggregation', () => {
  const service = new DashboardService({} as PrismaService, 48);
  const staff = {
    staffId: 'fictional-staff',
    role: StaffRole.ADMIN,
    storeIds: [],
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('combines purchases at the same store and sorts stores by code', async () => {
    jest.spyOn(service, 'countClaimsByPurchase').mockResolvedValue([
      { purchaseRecordId: 'p1', _count: { _all: 3 } },
      { purchaseRecordId: 'p2', _count: { _all: 2 } },
      { purchaseRecordId: 'p3', _count: { _all: 1 } },
    ]);
    const storeA = { id: 'a', code: '001', name: 'Fictional A' };
    const storeB = { id: 'b', code: '002', name: 'Fictional B' };
    jest.spyOn(service, 'findPurchaseStores').mockResolvedValue([
      { id: 'p3', store: storeA },
      { id: 'p2', store: storeB },
      { id: 'p1', store: storeB },
    ]);
    await expect(service.countClaimsByStore(staff)).resolves.toEqual([
      { storeId: 'a', code: '001', name: 'Fictional A', count: 1 },
      { storeId: 'b', code: '002', name: 'Fictional B', count: 5 },
    ]);
  });

  it('skips the metadata query when there are no permitted claims', async () => {
    jest.spyOn(service, 'countClaimsByPurchase').mockResolvedValue([]);
    const lookup = jest.spyOn(service, 'findPurchaseStores');
    await expect(service.countClaimsByStore(staff)).resolves.toEqual([]);
    expect(lookup).not.toHaveBeenCalled();
  });

  it('reports a missing purchase instead of silently understating the total', async () => {
    jest
      .spyOn(service, 'countClaimsByPurchase')
      .mockResolvedValue([
        { purchaseRecordId: 'missing-purchase', _count: { _all: 3 } },
      ]);
    jest.spyOn(service, 'findPurchaseStores').mockResolvedValue([]);
    await expect(service.countClaimsByStore(staff)).rejects.toThrow(
      'Missing purchase missing-purchase while counting claims by store.',
    );
  });

  it('propagates a grouping failure without querying metadata', async () => {
    const failure = new Error('Fictional grouping failure');
    jest.spyOn(service, 'countClaimsByPurchase').mockRejectedValue(failure);
    const lookup = jest.spyOn(service, 'findPurchaseStores');
    await expect(service.countClaimsByStore(staff)).rejects.toBe(failure);
    expect(lookup).not.toHaveBeenCalled();
  });

  it('propagates a metadata lookup failure', async () => {
    const failure = new Error('Fictional metadata failure');
    jest
      .spyOn(service, 'countClaimsByPurchase')
      .mockResolvedValue([{ purchaseRecordId: 'p1', _count: { _all: 1 } }]);
    jest.spyOn(service, 'findPurchaseStores').mockRejectedValue(failure);
    await expect(service.countClaimsByStore(staff)).rejects.toBe(failure);
  });
});
