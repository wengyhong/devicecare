import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AutomationAdminService } from '../src/automation/automation-admin.service.js';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { OutboxStatus, StaffRole } from '../src/generated/prisma/enums.js';

describe('Admin outbox event list', () => {
  const admin: StaffAccess = {
    staffId: '11111111-1111-4111-8111-111111111111',
    role: StaffRole.ADMIN,
    storeIds: [],
  };
  const items = [
    {
      id: '22222222-2222-4222-8222-222222222222',
      claimId: '33333333-3333-4333-8333-333333333333',
      eventType: 'claim.submitted',
      status: OutboxStatus.FAILED,
      attemptCount: 5,
      lastError: 'network',
      createdAt: new Date('2026-12-14T04:00:00Z'),
      nextAttemptAt: new Date('2026-12-14T04:01:00Z'),
      deliveredAt: null,
    },
  ];
  const findMany = jest.fn<(query: unknown) => Promise<typeof items>>();
  const count = jest.fn<(query: unknown) => Promise<number>>();
  const transaction =
    jest.fn<
      (queries: Promise<unknown>[], options: unknown) => Promise<unknown[]>
    >();
  const service = new AutomationAdminService({
    outboxEvent: { findMany, count },
    $transaction: transaction,
  } as unknown as PrismaService);
  const input = { page: 3, pageSize: 2, status: OutboxStatus.FAILED };

  beforeEach(() => {
    findMany.mockReset().mockResolvedValue(items);
    count.mockReset().mockResolvedValue(7);
    transaction
      .mockReset()
      .mockImplementation((queries) => Promise.all(queries));
  });

  it('returns paginated admin metadata using the same filter and a consistent snapshot', async () => {
    await expect(service.listEvents(input, admin)).resolves.toEqual({
      items,
      total: 7,
      page: 3,
      pageSize: 2,
    });
    expect(findMany).toHaveBeenCalledWith({
      where: { status: OutboxStatus.FAILED },
      skip: 4,
      take: 2,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        claimId: true,
        eventType: true,
        status: true,
        attemptCount: true,
        lastError: true,
        createdAt: true,
        nextAttemptAt: true,
        deliveredAt: true,
      },
    });
    expect(count).toHaveBeenCalledWith({
      where: { status: OutboxStatus.FAILED },
    });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transaction.mock.calls[0][0]).toHaveLength(2);
    expect(transaction.mock.calls[0][1]).toEqual({
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
    });
  });

  it.each(Object.values(OutboxStatus))(
    'uses the requested %s filter for both page and total',
    async (status) => {
      await service.listEvents({ ...input, status }, admin);
      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { status } }),
      );
      expect(count).toHaveBeenCalledWith({ where: { status } });
    },
  );

  it.each([
    StaffRole.STORE_STAFF,
    StaffRole.WAREHOUSE_STAFF,
    StaffRole.SUPPORT_STAFF,
    'SUPER_ADMIN',
  ])('denies %s before any database access', async (role) => {
    await expect(
      service.listEvents(input, {
        ...admin,
        role,
        storeIds: ['44444444-4444-4444-8444-444444444444'],
      } as StaffAccess),
    ).rejects.toMatchObject({ status: 403 });
    expect(findMany).not.toHaveBeenCalled();
    expect(count).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it('returns an empty page while preserving the total number of matching events', async () => {
    findMany.mockResolvedValue([]);
    await expect(
      service.listEvents({ ...input, page: 10 }, admin),
    ).resolves.toEqual({ items: [], total: 7, page: 10, pageSize: 2 });
  });

  it.each(['items', 'count', 'transaction'])(
    'propagates %s failure without returning partial results',
    async (stage) => {
      const failure = new Error('Fictional admin list database failure');
      if (stage === 'items') findMany.mockRejectedValue(failure);
      else if (stage === 'count') count.mockRejectedValue(failure);
      else transaction.mockRejectedValue(failure);
      await expect(service.listEvents(input, admin)).rejects.toBe(failure);
    },
  );
});
