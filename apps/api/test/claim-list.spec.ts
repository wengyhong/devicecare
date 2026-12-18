import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import { ClaimsService } from '../src/claims/claims.service.js';
import { OutboxService } from '../src/automation/outbox.service.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { ClaimStatus, StaffRole } from '../src/generated/prisma/enums.js';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach } from '@jest/globals';
import { RETURN_WINDOW_DAYS } from '../src/claims/claim-policy.js';

describe('Claim list query', () => {
  const staff: StaffAccess = {
    staffId: '11111111-1111-4111-8111-111111111111',
    role: StaffRole.STORE_STAFF,
    storeIds: ['22222222-2222-4222-8222-222222222222'],
  };
  const items = [{ id: '33333333-3333-4333-8333-333333333333' }];
  const findMany = jest.fn<(query: unknown) => Promise<typeof items>>();
  const count = jest.fn<(query: unknown) => Promise<number>>();
  const transaction =
    jest.fn<
      (queries: Promise<unknown>[], options: unknown) => Promise<unknown[]>
    >();
  let module: TestingModule | undefined;
  let service: ClaimsService;

  beforeEach(async () => {
    module = undefined;
    findMany.mockReset().mockResolvedValue(items);
    count.mockReset().mockResolvedValue(7);
    transaction
      .mockReset()
      .mockImplementation((queries) => Promise.all(queries));
    module = await Test.createTestingModule({
      providers: [
        ClaimsService,
        OutboxService,
        { provide: RETURN_WINDOW_DAYS, useValue: 14 },
        {
          provide: PrismaService,
          useValue: { claim: { findMany, count }, $transaction: transaction },
        },
      ],
    }).compile();
    service = module.get(ClaimsService);
  });

  afterEach(async () => {
    await module?.close();
  });

  it('paginates with deterministic ordering, selects summary fields, and returns metadata', async () => {
    const result = await service.list(
      { page: 3, pageSize: 2, status: ClaimStatus.SUBMITTED },
      staff,
    );
    expect(result).toEqual({ items, total: 7, page: 3, pageSize: 2 });
    const where = {
      AND: [
        { purchaseRecord: { storeId: { in: staff.storeIds } } },
        { status: ClaimStatus.SUBMITTED },
      ],
    };
    expect(findMany).toHaveBeenCalledWith({
      where,
      skip: 4,
      take: 2,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        type: true,
        status: true,
        createdAt: true,
        purchaseRecord: {
          select: {
            device: { select: { serialNumber: true } },
            store: { select: { code: true, name: true } },
          },
        },
      },
    });
    expect(count).toHaveBeenCalledWith({ where });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(transaction).toHaveBeenCalledWith(
      expect.arrayContaining([expect.any(Promise)]),
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      },
    );
  });

  it.each([
    { role: StaffRole.ADMIN, storeIds: [], scope: {} },
    {
      role: StaffRole.STORE_STAFF,
      storeIds: [],
      scope: { purchaseRecord: { storeId: { in: [] } } },
    },
    {
      role: StaffRole.SUPPORT_STAFF,
      storeIds: staff.storeIds,
      scope: { purchaseRecord: { storeId: { in: staff.storeIds } } },
    },
    {
      role: StaffRole.WAREHOUSE_STAFF,
      storeIds: [],
      scope: { assignedAssessorId: staff.staffId },
    },
  ])(
    'preserves $role scope in both queries without a status filter',
    async ({ role, storeIds, scope }) => {
      await service.list(
        { page: 1, pageSize: 20 },
        { ...staff, role, storeIds },
      );
      const where = { AND: [scope, {}] };
      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where, skip: 0, take: 20 }),
      );
      expect(count).toHaveBeenCalledWith({ where });
    },
  );

  it('returns an empty page while retaining the scoped total', async () => {
    findMany.mockResolvedValue([]);
    expect(await service.list({ page: 10, pageSize: 20 }, staff)).toEqual({
      items: [],
      total: 7,
      page: 10,
      pageSize: 20,
    });
  });

  it('rejects an unexpected role before querying or opening a transaction', async () => {
    const malformed = {
      ...staff,
      role: 'SUPER_ADMIN',
    } as unknown as StaffAccess;
    await expect(
      service.list({ page: 1, pageSize: 20 }, malformed),
    ).rejects.toMatchObject({ status: 403 });
    expect(findMany).not.toHaveBeenCalled();
    expect(count).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it.each(['items', 'count', 'transaction'])(
    'propagates a failed %s operation without returning partial success',
    async (stage) => {
      const failure = new Error('Fictional list database failure');
      if (stage === 'items') findMany.mockRejectedValue(failure);
      else if (stage === 'count') count.mockRejectedValue(failure);
      else transaction.mockRejectedValue(failure);
      await expect(service.list({ page: 1, pageSize: 20 }, staff)).rejects.toBe(
        failure,
      );
    },
  );
});
