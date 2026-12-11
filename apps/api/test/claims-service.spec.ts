import 'reflect-metadata';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import { ClaimsService } from '../src/claims/claims.service.js';
import { OutboxService } from '../src/automation/outbox.service.js';
import { RETURN_WINDOW_DAYS } from '../src/claims/claim-policy.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

describe('ClaimsService purchase access', () => {
  const purchaseId = '11111111-1111-4111-8111-111111111111';
  const storeId = '22222222-2222-4222-8222-222222222222';
  const otherStoreId = '33333333-3333-4333-8333-333333333333';
  const staff: StaffAccess = {
    staffId: '44444444-4444-4444-8444-444444444444',
    role: StaffRole.STORE_STAFF,
    storeIds: [storeId],
  };
  const purchase = {
    id: purchaseId,
    storeId,
    purchasedOn: new Date('2026-12-01T00:00:00.000Z'),
    warrantyMonths: 12,
  };
  const select = {
    id: true,
    storeId: true,
    purchasedOn: true,
    warrantyMonths: true,
  };
  const findFirst =
    jest.fn<(query: unknown) => Promise<typeof purchase | null>>();
  let module: TestingModule | undefined;
  let service: ClaimsService;

  beforeEach(async () => {
    module = undefined;
    findFirst.mockReset().mockResolvedValue(purchase);
    module = await Test.createTestingModule({
      providers: [
        ClaimsService,
        OutboxService,
        { provide: RETURN_WINDOW_DAYS, useValue: 14 },
        { provide: PrismaService, useValue: { purchaseRecord: { findFirst } } },
      ],
    }).compile();
    service = module.get(ClaimsService);
  });

  afterEach(async () => {
    await module?.close();
  });

  it('returns the purchase using its ID and all current assigned stores', async () => {
    await expect(
      service.findPurchaseForSubmission(purchaseId, {
        ...staff,
        storeIds: [storeId, otherStoreId],
      }),
    ).resolves.toBe(purchase);
    expect(findFirst).toHaveBeenCalledTimes(1);
    expect(findFirst).toHaveBeenCalledWith({
      where: { id: purchaseId, storeId: { in: [storeId, otherStoreId] } },
      select,
    });
  });

  it.each([{ storeIds: [] }, { storeIds: [otherStoreId] }])(
    'keeps the requested purchase ID for Admin with assignments $storeIds',
    async ({ storeIds }) => {
      await expect(
        service.findPurchaseForSubmission(purchaseId, {
          ...staff,
          role: StaffRole.ADMIN,
          storeIds,
        }),
      ).resolves.toBe(purchase);
      expect(findFirst).toHaveBeenCalledWith({
        where: { id: purchaseId },
        select,
      });
    },
  );

  it.each([StaffRole.WAREHOUSE_STAFF, StaffRole.SUPPORT_STAFF])(
    'denies %s before querying despite a matching assignment',
    async (role) => {
      await expect(
        service.findPurchaseForSubmission(purchaseId, { ...staff, role }),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(findFirst).not.toHaveBeenCalled();
    },
  );

  it('keeps staff with no assignments restricted', async () => {
    findFirst.mockResolvedValue(null);
    await expect(
      service.findPurchaseForSubmission(purchaseId, { ...staff, storeIds: [] }),
    ).rejects.toMatchObject({ status: 404, message: 'Purchase not found' });
    expect(findFirst).toHaveBeenCalledWith({
      where: { id: purchaseId, storeId: { in: [] } },
      select,
    });
  });

  it.each([StaffRole.STORE_STAFF, StaffRole.ADMIN])(
    'returns a generic 404 for a null result for %s',
    async (role) => {
      findFirst.mockResolvedValue(null);
      const result = service.findPurchaseForSubmission(purchaseId, {
        ...staff,
        role,
      });
      await expect(result).rejects.toBeInstanceOf(NotFoundException);
      await expect(result).rejects.toMatchObject({
        status: 404,
        response: {
          statusCode: 404,
          error: 'Not Found',
          message: 'Purchase not found',
        },
      });
    },
  );

  it('propagates database errors instead of misreporting a missing purchase', async () => {
    const failure = new Error('Fictional purchase lookup failure');
    findFirst.mockRejectedValue(failure);
    await expect(
      service.findPurchaseForSubmission(purchaseId, staff),
    ).rejects.toBe(failure);
  });

  it('uses changed server-resolved assignments for each call', async () => {
    await service.findPurchaseForSubmission(purchaseId, staff);
    await service.findPurchaseForSubmission(purchaseId, {
      ...staff,
      storeIds: [otherStoreId],
    });
    expect(findFirst).toHaveBeenNthCalledWith(1, {
      where: { id: purchaseId, storeId: { in: [storeId] } },
      select,
    });
    expect(findFirst).toHaveBeenNthCalledWith(2, {
      where: { id: purchaseId, storeId: { in: [otherStoreId] } },
      select,
    });
  });
});
