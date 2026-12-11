import 'reflect-metadata';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { ClaimsService } from '../src/claims/claims.service.js';
import { OutboxService } from '../src/automation/outbox.service.js';
import { ClaimsController } from '../src/claims/claims.controller.js';
import { RETURN_WINDOW_DAYS } from '../src/claims/claim-policy.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { StaffAuthGuard } from '../src/auth/staff-auth.guard.js';
import type { StaffRequest } from '../src/auth/staff-request.js';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import {
  ClaimHistoryAction,
  ClaimStatus,
  StaffRole,
} from '../src/generated/prisma/enums.js';

describe('Claim history reads', () => {
  const claimId = '11111111-1111-4111-8111-111111111111';
  const staff: StaffAccess = {
    staffId: '22222222-2222-4222-8222-222222222222',
    role: StaffRole.STORE_STAFF,
    storeIds: ['33333333-3333-4333-8333-333333333333'],
  };
  const entry = {
    id: '44444444-4444-4444-8444-444444444444',
    claimVersion: 1,
    action: ClaimHistoryAction.CLAIM_SUBMITTED,
    fromStatus: null,
    toStatus: ClaimStatus.SUBMITTED,
    createdAt: new Date('2026-12-04T12:00:00.123+08:00'),
    actor: { id: staff.staffId, displayName: 'Fictional Staff' },
    changes: { policyVersion: 'v1', description: 'Fictional note' },
  };
  const findFirst =
    jest.fn<
      (query: unknown) => Promise<{ history: (typeof entry)[] } | null>
    >();
  let module: TestingModule | undefined;
  let service: ClaimsService;
  let controller: ClaimsController;
  beforeEach(async () => {
    module = undefined;
    findFirst.mockReset().mockResolvedValue({ history: [entry] });
    module = await Test.createTestingModule({
      controllers: [ClaimsController],
      providers: [
        ClaimsService,
        OutboxService,
        { provide: RETURN_WINDOW_DAYS, useValue: 14 },
        { provide: PrismaService, useValue: { claim: { findFirst } } },
      ],
    })
      .overrideGuard(StaffAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();
    service = module.get(ClaimsService);
    controller = module.get(ClaimsController);
  });
  afterEach(async () => {
    await module?.close();
  });

  it('queries through the authorised claim and selects ordered audit fields without Auth data', async () => {
    expect(await service.findHistory(claimId, staff)).toEqual([entry]);
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        AND: [
          { purchaseRecord: { storeId: { in: staff.storeIds } } },
          { id: claimId },
        ],
      },
      select: {
        history: {
          orderBy: { claimVersion: 'desc' },
          select: {
            id: true,
            claimVersion: true,
            action: true,
            fromStatus: true,
            toStatus: true,
            createdAt: true,
            changes: true,
            actor: { select: { id: true, displayName: true } },
          },
        },
      },
    });
  });
  it.each([
    { role: StaffRole.ADMIN, scope: {} },
    {
      role: StaffRole.SUPPORT_STAFF,
      scope: { purchaseRecord: { storeId: { in: staff.storeIds } } },
    },
    {
      role: StaffRole.WAREHOUSE_STAFF,
      scope: { assignedAssessorId: staff.staffId },
    },
  ])('retains target ID and $role scope', async ({ role, scope }) => {
    await service.findHistory(claimId, { ...staff, role });
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { AND: [scope, { id: claimId }] } }),
    );
  });
  it('returns an empty array only for an authorised existing claim', async () => {
    findFirst.mockResolvedValue({ history: [] });
    expect(await service.findHistory(claimId, staff)).toEqual([]);
  });
  it('returns generic 404 for a missing or inaccessible claim', async () => {
    findFirst.mockResolvedValue(null);
    await expect(service.findHistory(claimId, staff)).rejects.toMatchObject({
      status: 404,
      message: 'Claim not found',
    });
  });
  it('fails closed before querying for an unexpected role', async () => {
    await expect(
      service.findHistory(claimId, {
        ...staff,
        role: 'UNKNOWN',
      } as unknown as StaffAccess),
    ).rejects.toMatchObject({ status: 403 });
    expect(findFirst).not.toHaveBeenCalled();
  });
  it('propagates database failures instead of returning an empty history', async () => {
    const failure = new Error('Fictional history failure');
    findFirst.mockRejectedValue(failure);
    await expect(service.findHistory(claimId, staff)).rejects.toBe(failure);
  });
  it('maps the controller response with UTC instants and preserves JSON changes', async () => {
    expect(
      await controller.findHistory(claimId, { staff } as StaffRequest),
    ).toEqual([{ ...entry, createdAt: '2026-12-04T04:00:00.123Z' }]);
  });
  it('rejects missing staff in the controller before querying', async () => {
    await expect(
      controller.findHistory(claimId, {} as StaffRequest),
    ).rejects.toMatchObject({ status: 401 });
    expect(findFirst).not.toHaveBeenCalled();
  });
});
