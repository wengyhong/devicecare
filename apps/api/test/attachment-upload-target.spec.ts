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
import { AttachmentService } from '../src/attachments/attachment.service.js';
import { AttachmentStorageService } from '../src/attachments/attachment-storage.service.js';
import { STORAGE_BUCKET } from '../src/attachments/storage-client.provider.js';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { ClaimStatus, StaffRole } from '../src/generated/prisma/enums.js';
import type { Prisma } from '../src/generated/prisma/client.js';

describe('Attachment upload target lookup', () => {
  const claimId = '11111111-1111-4111-8111-111111111111';
  const staff: StaffAccess = {
    staffId: '22222222-2222-4222-8222-222222222222',
    role: StaffRole.STORE_STAFF,
    storeIds: ['33333333-3333-4333-8333-333333333333'],
  };
  const claim = { id: claimId, status: ClaimStatus.SUBMITTED as ClaimStatus };
  const findFirst = jest.fn<(query: unknown) => Promise<typeof claim | null>>();
  let module: TestingModule | undefined;
  let service: AttachmentService;

  beforeEach(async () => {
    module = undefined;
    findFirst.mockReset().mockResolvedValue(claim);
    module = await Test.createTestingModule({
      providers: [
        AttachmentService,
        { provide: AttachmentStorageService, useValue: {} },
        { provide: STORAGE_BUCKET, useValue: 'fictional-photos' },
        { provide: PrismaService, useValue: { claim: { findFirst } } },
      ],
    }).compile();
    service = module.get(AttachmentService);
  });
  afterEach(async () => {
    await module?.close();
  });

  it.each([
    { role: StaffRole.ADMIN, scope: {} },
    {
      role: StaffRole.STORE_STAFF,
      scope: { purchaseRecord: { storeId: { in: staff.storeIds } } },
    },
    {
      role: StaffRole.WAREHOUSE_STAFF,
      scope: { assignedAssessorId: staff.staffId },
    },
  ])(
    'combines claim ID and $role scope in the database query',
    async ({ role, scope }) => {
      await expect(
        service.findClaimForUpload(claimId, { ...staff, role }),
      ).resolves.toBe(claim);
      expect(findFirst).toHaveBeenCalledTimes(1);
      expect(findFirst).toHaveBeenCalledWith({
        where: { AND: [{ id: claimId }, scope] },
        select: { id: true, status: true },
      });
    },
  );

  it('keeps store staff with no assignments restricted', async () => {
    findFirst.mockResolvedValue(null);
    await expect(
      service.findClaimForUpload(claimId, { ...staff, storeIds: [] }),
    ).rejects.toMatchObject({ status: 404 });
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        AND: [{ id: claimId }, { purchaseRecord: { storeId: { in: [] } } }],
      },
      select: { id: true, status: true },
    });
  });

  it.each([StaffRole.SUPPORT_STAFF, 'UNKNOWN'])(
    'denies %s before querying',
    async (role) => {
      await expect(
        service.findClaimForUpload(claimId, { ...staff, role } as StaffAccess),
      ).rejects.toMatchObject({ status: 403 });
      expect(findFirst).not.toHaveBeenCalled();
    },
  );

  it.each([StaffRole.ADMIN, StaffRole.STORE_STAFF, StaffRole.WAREHOUSE_STAFF])(
    'returns a generic 404 for missing or out-of-scope results as %s',
    async (role) => {
      findFirst.mockResolvedValue(null);
      await expect(
        service.findClaimForUpload(claimId, { ...staff, role }),
      ).rejects.toMatchObject({ status: 404, message: 'Claim not found' });
    },
  );

  for (const role of [
    StaffRole.ADMIN,
    StaffRole.STORE_STAFF,
    StaffRole.WAREHOUSE_STAFF,
  ]) {
    it.each([
      ClaimStatus.SUBMITTED,
      ClaimStatus.ASSESSMENT,
      ClaimStatus.DECISION_PENDING,
      ClaimStatus.ACTION_IN_PROGRESS,
    ])(`allows status %s for an authorised ${role} lookup`, async (status) => {
      const result = { ...claim, status };
      findFirst.mockResolvedValue(result);
      await expect(
        service.findClaimForUpload(claimId, { ...staff, role }),
      ).resolves.toBe(result);
    });
    it(`rejects Resolved for ${role}`, async () => {
      findFirst.mockResolvedValue({ ...claim, status: ClaimStatus.RESOLVED });
      await expect(
        service.findClaimForUpload(claimId, { ...staff, role }),
      ).rejects.toMatchObject({
        status: 409,
        message: 'Photos cannot be uploaded to resolved claims',
      });
    });
  }

  it('uses the supplied transaction client for the scoped lookup', async () => {
    const transactionFind = jest
      .fn<(query: unknown) => Promise<typeof claim | null>>()
      .mockResolvedValue(claim);
    const tx = {
      claim: { findFirst: transactionFind },
    } as unknown as Prisma.TransactionClient;
    await expect(service.findClaimForUpload(claimId, staff, tx)).resolves.toBe(
      claim,
    );
    expect(transactionFind).toHaveBeenCalledWith({
      where: {
        AND: [
          { id: claimId },
          { purchaseRecord: { storeId: { in: staff.storeIds } } },
        ],
      },
      select: { id: true, status: true },
    });
    expect(findFirst).not.toHaveBeenCalled();
  });

  it.each([
    { result: null, status: 404 },
    { result: { ...claim, status: ClaimStatus.RESOLVED }, status: 409 },
  ])(
    'validates the transaction result and returns $status without falling back',
    async ({ result, status }) => {
      const transactionFind = jest
        .fn<(query: unknown) => Promise<typeof claim | null>>()
        .mockResolvedValue(result);
      const tx = {
        claim: { findFirst: transactionFind },
      } as unknown as Prisma.TransactionClient;
      await expect(
        service.findClaimForUpload(claimId, staff, tx),
      ).rejects.toMatchObject({ status });
      expect(findFirst).not.toHaveBeenCalled();
    },
  );

  it('denies support staff before querying the supplied transaction', async () => {
    const transactionFind = jest.fn();
    const tx = {
      claim: { findFirst: transactionFind },
    } as unknown as Prisma.TransactionClient;
    await expect(
      service.findClaimForUpload(
        claimId,
        { ...staff, role: StaffRole.SUPPORT_STAFF },
        tx,
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(transactionFind).not.toHaveBeenCalled();
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('propagates a transaction lookup failure without falling back', async () => {
    const failure = new Error('Fictional transaction read failure');
    const transactionFind = jest
      .fn<(query: unknown) => Promise<typeof claim | null>>()
      .mockRejectedValue(failure);
    const tx = {
      claim: { findFirst: transactionFind },
    } as unknown as Prisma.TransactionClient;
    await expect(service.findClaimForUpload(claimId, staff, tx)).rejects.toBe(
      failure,
    );
    expect(findFirst).not.toHaveBeenCalled();
  });

  it('propagates database failures instead of reporting a missing claim', async () => {
    const failure = new Error('Fictional database failure');
    findFirst.mockRejectedValue(failure);
    await expect(service.findClaimForUpload(claimId, staff)).rejects.toBe(
      failure,
    );
  });
});
