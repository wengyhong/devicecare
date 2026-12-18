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
import { NotFoundException } from '@nestjs/common';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import { ClaimsService } from '../src/claims/claims.service.js';
import { OutboxService } from '../src/automation/outbox.service.js';
import { RETURN_WINDOW_DAYS } from '../src/claims/claim-policy.js';
import { PrismaService } from '../src/database/prisma.service.js';
import {
  ClaimStatus,
  ClaimHistoryAction,
  ClaimType,
  StaffRole,
} from '../src/generated/prisma/enums.js';

describe('Claim detail lookup', () => {
  const claimId = '11111111-1111-4111-8111-111111111111';
  const staff: StaffAccess = {
    staffId: '22222222-2222-4222-8222-222222222222',
    role: StaffRole.STORE_STAFF,
    storeIds: ['33333333-3333-4333-8333-333333333333'],
  };
  const timestamp = new Date('2026-12-04T04:00:00.000Z');
  const details: Awaited<ReturnType<ClaimsService['findDetails']>> = {
    id: claimId,
    type: ClaimType.WARRANTY,
    status: ClaimStatus.SUBMITTED,
    description: 'Fictional power failure',
    version: 1,
    createdAt: timestamp,
    updatedAt: timestamp,
    resolvedAt: null,
    assignedAssessor: null,
    decision: null,
    history: [],
    assessment: null,
    purchaseRecord: {
      id: '44444444-4444-4444-8444-444444444444',
      purchasedOn: new Date('2026-12-01T00:00:00Z'),
      warrantyMonths: 12,
      device: {
        serialNumber: 'DEMO-123',
        brand: 'Fictional Devices',
        modelName: 'Demo Phone',
      },
      store: { code: 'KL001', name: 'Fictional Store' },
    },
  };
  const findFirst =
    jest.fn<(query: unknown) => Promise<typeof details | null>>();
  let module: TestingModule | undefined;
  let service: ClaimsService;

  beforeEach(async () => {
    module = undefined;
    findFirst.mockReset().mockResolvedValue(details);
    module = await Test.createTestingModule({
      providers: [
        ClaimsService,
        OutboxService,
        { provide: RETURN_WINDOW_DAYS, useValue: 14 },
        { provide: PrismaService, useValue: { claim: { findFirst } } },
      ],
    }).compile();
    service = module.get(ClaimsService);
  });

  afterEach(async () => {
    await module?.close();
  });

  it('returns the selected claim and purchase details without losing dates or nullable resolution', async () => {
    await expect(service.findDetails(claimId, staff)).resolves.toBe(details);
    expect(findFirst).toHaveBeenCalledTimes(1);
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        AND: [
          { purchaseRecord: { storeId: { in: staff.storeIds } } },
          { id: claimId },
        ],
      },
      select: {
        id: true,
        type: true,
        status: true,
        description: true,
        version: true,
        createdAt: true,
        updatedAt: true,
        resolvedAt: true,
        assignedAssessor: { select: { id: true, displayName: true } },
        history: {
          where: { action: ClaimHistoryAction.ACTION_COMPLETED },
          orderBy: { claimVersion: 'desc' },
          take: 1,
          select: {
            changes: true,
            createdAt: true,
            actor: { select: { id: true, displayName: true } },
          },
        },
        decision: {
          select: {
            id: true,
            outcome: true,
            rejectionReason: true,
            createdAt: true,
            decidedBy: { select: { id: true, displayName: true } },
          },
        },
        assessment: {
          select: {
            id: true,
            assessorId: true,
            findings: true,
            createdAt: true,
            assessor: { select: { id: true, displayName: true } },
          },
        },
        purchaseRecord: {
          select: {
            id: true,
            purchasedOn: true,
            warrantyMonths: true,
            device: {
              select: { serialNumber: true, brand: true, modelName: true },
            },
            store: { select: { code: true, name: true } },
          },
        },
      },
    });
  });

  it.each([
    { role: StaffRole.ADMIN, scope: {} },
    {
      role: StaffRole.STORE_STAFF,
      scope: { purchaseRecord: { storeId: { in: staff.storeIds } } },
    },
    {
      role: StaffRole.SUPPORT_STAFF,
      scope: { purchaseRecord: { storeId: { in: staff.storeIds } } },
    },
    {
      role: StaffRole.WAREHOUSE_STAFF,
      scope: { assignedAssessorId: staff.staffId },
    },
  ])(
    'combines the requested ID with the $role scope',
    async ({ role, scope }) => {
      await expect(
        service.findDetails(claimId, { ...staff, role }),
      ).resolves.toBe(details);
      expect(findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { AND: [scope, { id: claimId }] } }),
      );
    },
  );

  it.each([StaffRole.STORE_STAFF, StaffRole.SUPPORT_STAFF])(
    'keeps an empty store list restricted for %s',
    async (role) => {
      findFirst.mockResolvedValue(null);
      await expect(
        service.findDetails(claimId, { ...staff, role, storeIds: [] }),
      ).rejects.toMatchObject({ status: 404 });
      expect(findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            AND: [{ purchaseRecord: { storeId: { in: [] } } }, { id: claimId }],
          },
        }),
      );
    },
  );

  it.each(Object.values(StaffRole))(
    'returns the same generic 404 for a null result for %s',
    async (role) => {
      findFirst.mockResolvedValue(null);
      const result = service.findDetails(claimId, { ...staff, role });
      await expect(result).rejects.toBeInstanceOf(NotFoundException);
      await expect(result).rejects.toMatchObject({
        status: 404,
        response: {
          statusCode: 404,
          error: 'Not Found',
          message: 'Claim not found',
        },
      });
    },
  );

  it('rejects an unexpected role before any database access', async () => {
    const malformed = {
      ...staff,
      role: 'SUPER_ADMIN',
    } as unknown as StaffAccess;
    await expect(service.findDetails(claimId, malformed)).rejects.toMatchObject(
      { status: 403 },
    );
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('propagates database failures instead of misreporting a missing claim', async () => {
    const failure = new Error('Fictional claim detail database failure');
    findFirst.mockRejectedValue(failure);
    await expect(service.findDetails(claimId, staff)).rejects.toBe(failure);
  });
});
