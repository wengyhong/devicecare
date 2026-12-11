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
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import { ClaimsService } from '../src/claims/claims.service.js';
import { OutboxService } from '../src/automation/outbox.service.js';
import { RETURN_WINDOW_DAYS } from '../src/claims/claim-policy.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { ClaimStatus, StaffRole } from '../src/generated/prisma/enums.js';
import type { Prisma } from '../src/generated/prisma/client.js';

describe('Claim eligibility for beginning assessment', () => {
  const claimId = '11111111-1111-4111-8111-111111111111';
  const warehouse: StaffAccess = {
    staffId: '22222222-2222-4222-8222-222222222222',
    role: StaffRole.WAREHOUSE_STAFF,
    storeIds: [],
  };
  const claim = {
    id: claimId,
    status: ClaimStatus.SUBMITTED as ClaimStatus,
    version: 3,
    assignedAssessorId: warehouse.staffId,
  };
  const query = {
    where: { id: claimId, assignedAssessorId: warehouse.staffId },
    select: { id: true, status: true, version: true, assignedAssessorId: true },
  };
  const findFirst = jest.fn<(query: unknown) => Promise<typeof claim | null>>();
  let module: TestingModule | undefined;
  let service: ClaimsService;

  beforeEach(async () => {
    module = undefined;
    findFirst.mockReset().mockResolvedValue({ ...claim });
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

  it.each([
    { storeIds: [] },
    { storeIds: ['33333333-3333-4333-8333-333333333333'] },
  ])(
    'queries by current assessor rather than store memberships %j',
    async ({ storeIds }) => {
      await expect(
        service.findClaimForAssessment(claimId, 3, { ...warehouse, storeIds }),
      ).resolves.toEqual(claim);
      expect(findFirst).toHaveBeenCalledTimes(1);
      expect(findFirst).toHaveBeenCalledWith(query);
    },
  );

  it.each([
    StaffRole.ADMIN,
    StaffRole.STORE_STAFF,
    StaffRole.SUPPORT_STAFF,
    'UNKNOWN',
  ])(
    'denies role %s before querying even if its ID matches the assessor',
    async (role) => {
      await expect(
        service.findClaimForAssessment(claimId, 3, {
          ...warehouse,
          role,
        } as StaffAccess),
      ).rejects.toMatchObject({ status: 403 });
      expect(findFirst).not.toHaveBeenCalled();
    },
  );

  it('returns generic 404 when the scoped lookup finds no claim', async () => {
    findFirst.mockResolvedValue(null);
    await expect(
      service.findClaimForAssessment(claimId, 3, warehouse),
    ).rejects.toMatchObject({ status: 404, message: 'Claim not found' });
  });

  it.each([2, 4])(
    'rejects mismatched expected version %s',
    async (expectedVersion) => {
      await expect(
        service.findClaimForAssessment(claimId, expectedVersion, warehouse),
      ).rejects.toMatchObject({
        status: 409,
        message: 'Claim has changed. Refresh and try again',
      });
    },
  );

  it.each([
    ClaimStatus.ASSESSMENT,
    ClaimStatus.DECISION_PENDING,
    ClaimStatus.ACTION_IN_PROGRESS,
    ClaimStatus.RESOLVED,
  ])('rejects status %s even with a matching version', async (status) => {
    findFirst.mockResolvedValue({ ...claim, status });
    await expect(
      service.findClaimForAssessment(claimId, 3, warehouse),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Only submitted claims can begin assessment',
    });
  });

  it('reports a stale version before an incompatible status', async () => {
    findFirst.mockResolvedValue({ ...claim, status: ClaimStatus.ASSESSMENT });
    await expect(
      service.findClaimForAssessment(claimId, 2, warehouse),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Claim has changed. Refresh and try again',
    });
  });

  it('uses the supplied transaction client instead of the regular client', async () => {
    const transactionFindFirst = jest
      .fn<(query: unknown) => Promise<typeof claim | null>>()
      .mockResolvedValue({ ...claim, version: 4 });
    const tx = {
      claim: { findFirst: transactionFindFirst },
    } as unknown as Prisma.TransactionClient;
    await expect(
      service.findClaimForAssessment(claimId, 4, warehouse, tx),
    ).resolves.toEqual({ ...claim, version: 4 });
    expect(transactionFindFirst).toHaveBeenCalledWith(query);
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('enforces missing-claim handling on the transaction result without falling back', async () => {
    const transactionFindFirst = jest
      .fn<(query: unknown) => Promise<typeof claim | null>>()
      .mockResolvedValue(null);
    const tx = {
      claim: { findFirst: transactionFindFirst },
    } as unknown as Prisma.TransactionClient;
    await expect(
      service.findClaimForAssessment(claimId, 3, warehouse, tx),
    ).rejects.toMatchObject({ status: 404 });
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('propagates database failures rather than returning a missing claim', async () => {
    const failure = new Error('Fictional database failure');
    findFirst.mockRejectedValue(failure);
    await expect(
      service.findClaimForAssessment(claimId, 3, warehouse),
    ).rejects.toBe(failure);
  });
});
