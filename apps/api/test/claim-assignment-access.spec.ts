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

describe('Claim assignment eligibility', () => {
  const claimId = '11111111-1111-4111-8111-111111111111';
  const assessorId = '22222222-2222-4222-8222-222222222222';
  const admin: StaffAccess = {
    staffId: '33333333-3333-4333-8333-333333333333',
    role: StaffRole.ADMIN,
    storeIds: [],
  };
  type AssignmentClaim = {
    id: string;
    status: ClaimStatus;
    version: number;
    assignedAssessorId: string | null;
  };
  const claim: AssignmentClaim = {
    id: claimId,
    status: ClaimStatus.SUBMITTED,
    version: 3,
    assignedAssessorId: null,
  };
  const findUnique =
    jest.fn<(query: unknown) => Promise<AssignmentClaim | null>>();
  let module: TestingModule | undefined;
  let service: ClaimsService;

  beforeEach(async () => {
    module = undefined;
    findUnique.mockReset().mockResolvedValue({ ...claim });
    module = await Test.createTestingModule({
      providers: [
        ClaimsService,
        OutboxService,
        { provide: RETURN_WINDOW_DAYS, useValue: 14 },
        { provide: PrismaService, useValue: { claim: { findUnique } } },
      ],
    }).compile();
    service = module.get(ClaimsService);
  });

  afterEach(async () => {
    await module?.close();
  });

  it.each([null, assessorId])(
    'returns a submitted claim with matching version and assessor %s',
    async (assignedAssessorId) => {
      const record = { ...claim, assignedAssessorId };
      findUnique.mockResolvedValue(record);
      await expect(
        service.findClaimForAssignment(claimId, 3, admin),
      ).resolves.toEqual(record);
      expect(findUnique).toHaveBeenCalledTimes(1);
      expect(findUnique).toHaveBeenCalledWith({
        where: { id: claimId },
        select: {
          id: true,
          status: true,
          version: true,
          assignedAssessorId: true,
        },
      });
    },
  );

  it.each([
    StaffRole.STORE_STAFF,
    StaffRole.WAREHOUSE_STAFF,
    StaffRole.SUPPORT_STAFF,
  ])('denies %s before querying', async (role) => {
    await expect(
      service.findClaimForAssignment(claimId, 3, {
        ...admin,
        role,
        storeIds: [assessorId],
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('fails closed for an unexpected role', async () => {
    await expect(
      service.findClaimForAssignment(claimId, 3, {
        ...admin,
        role: 'UNKNOWN',
      } as unknown as StaffAccess),
    ).rejects.toMatchObject({ status: 403 });
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('returns 404 for a missing claim before checking its version', async () => {
    findUnique.mockResolvedValue(null);
    await expect(
      service.findClaimForAssignment(claimId, 3, admin),
    ).rejects.toMatchObject({ status: 404, message: 'Claim not found' });
  });

  it.each([2, 4])(
    'rejects mismatched expected version %s',
    async (expectedVersion) => {
      await expect(
        service.findClaimForAssignment(claimId, expectedVersion, admin),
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
  ])(
    'rejects assignment while %s even with the current version',
    async (status) => {
      findUnique.mockResolvedValue({ ...claim, status });
      await expect(
        service.findClaimForAssignment(claimId, 3, admin),
      ).rejects.toMatchObject({
        status: 409,
        message: 'Only submitted claims can be assigned',
      });
    },
  );

  it('reports a stale version before an incompatible status', async () => {
    findUnique.mockResolvedValue({ ...claim, status: ClaimStatus.RESOLVED });
    await expect(
      service.findClaimForAssignment(claimId, 2, admin),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Claim has changed. Refresh and try again',
    });
  });

  it('uses the supplied transaction client instead of the default client', async () => {
    const record = { ...claim, version: 4, assignedAssessorId: assessorId };
    const transactionFindUnique = jest
      .fn<(query: unknown) => Promise<AssignmentClaim | null>>()
      .mockResolvedValue(record);
    const transaction = {
      claim: { findUnique: transactionFindUnique },
    } as unknown as Prisma.TransactionClient;
    await expect(
      service.findClaimForAssignment(claimId, 4, admin, transaction),
    ).resolves.toEqual(record);
    expect(transactionFindUnique).toHaveBeenCalledWith({
      where: { id: claimId },
      select: {
        id: true,
        status: true,
        version: true,
        assignedAssessorId: true,
      },
    });
    expect(transactionFindUnique).toHaveBeenCalledTimes(1);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('applies the version check to the transaction result', async () => {
    const transactionFindUnique = jest
      .fn<(query: unknown) => Promise<AssignmentClaim | null>>()
      .mockResolvedValue({ ...claim, version: 4 });
    const transaction = {
      claim: { findUnique: transactionFindUnique },
    } as unknown as Prisma.TransactionClient;
    await expect(
      service.findClaimForAssignment(claimId, 3, admin, transaction),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Claim has changed. Refresh and try again',
    });
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('propagates database failures', async () => {
    const failure = new Error('Fictional database failure');
    findUnique.mockRejectedValue(failure);
    await expect(
      service.findClaimForAssignment(claimId, 3, admin),
    ).rejects.toBe(failure);
  });
});
