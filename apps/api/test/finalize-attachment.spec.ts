import 'reflect-metadata';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { AttachmentService } from '../src/attachments/attachment.service.js';
import type { AttachmentStorageService } from '../src/attachments/attachment-storage.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import type { Attachment, Prisma } from '../src/generated/prisma/client.js';
import {
  AttachmentStatus,
  ClaimStatus,
  StaffRole,
} from '../src/generated/prisma/enums.js';

describe('Attachment finalisation transaction', () => {
  const claim = {
    id: '11111111-1111-4111-8111-111111111111',
    status: ClaimStatus.SUBMITTED,
  };
  const staff: StaffAccess = {
    staffId: '22222222-2222-4222-8222-222222222222',
    role: StaffRole.STORE_STAFF,
    storeIds: ['33333333-3333-4333-8333-333333333333'],
  };
  const attachmentId = '44444444-4444-4444-8444-444444444444';
  const instant = new Date('2026-12-08T04:00:00.123Z');
  const saved: Attachment = {
    id: attachmentId,
    claimId: claim.id,
    uploadedById: staff.staffId,
    bucket: 'fictional-photos',
    objectPath: `claims/${claim.id}/${attachmentId}.png`,
    mimeType: 'image/png',
    sizeBytes: 128,
    status: AttachmentStatus.AVAILABLE,
    availableAt: instant,
    createdAt: instant,
    updatedAt: instant,
  };
  const findFirst =
    jest.fn<
      (
        query: unknown,
      ) => Promise<{ id: string; status: AttachmentStatus } | null>
    >();
  const updateMany = jest.fn<(query: unknown) => Promise<{ count: number }>>();
  const findUniqueOrThrow = jest.fn<(query: unknown) => Promise<Attachment>>();
  const upload = jest.fn();
  const tx = {
    attachment: { findFirst, updateMany, findUniqueOrThrow },
  } as unknown as Prisma.TransactionClient;
  const transaction =
    jest.fn<
      (
        callback: (client: Prisma.TransactionClient) => Promise<Attachment>,
      ) => Promise<Attachment>
    >();
  let service: AttachmentService;
  let lock: jest.SpiedFunction<AttachmentService['lockClaimForUpload']>;

  beforeEach(() => {
    jest.useFakeTimers({ now: instant });
    findFirst.mockReset().mockResolvedValue({
      id: attachmentId,
      status: AttachmentStatus.PENDING,
    });
    updateMany.mockReset().mockResolvedValue({ count: 1 });
    findUniqueOrThrow.mockReset().mockResolvedValue(saved);
    upload.mockReset();
    transaction
      .mockReset()
      .mockImplementation(async (callback) => callback(tx));
    service = new AttachmentService(
      { $transaction: transaction } as unknown as PrismaService,
      saved.bucket,
      { upload } as unknown as AttachmentStorageService,
    );
    lock = jest.spyOn(service, 'lockClaimForUpload').mockResolvedValue(claim);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });
  function expectNoAttachmentWrites() {
    expect(updateMany).not.toHaveBeenCalled();
    expect(findUniqueOrThrow).not.toHaveBeenCalled();
  }

  it.each([StaffRole.ADMIN, StaffRole.STORE_STAFF, StaffRole.WAREHOUSE_STAFF])(
    'finalises as authorised %s using one transaction and returns the saved record',
    async (role) => {
      const caller = { ...staff, role };
      await expect(
        service.finalizeAttachment(claim.id, attachmentId, caller),
      ).resolves.toBe(saved);
      expect(transaction).toHaveBeenCalledTimes(1);
      expect(lock).toHaveBeenCalledWith(claim.id, caller, tx);
      expect(findFirst).toHaveBeenCalledWith({
        where: {
          id: attachmentId,
          claimId: claim.id,
          uploadedById: caller.staffId,
        },
        select: { id: true, status: true },
      });
      expect(updateMany).toHaveBeenCalledWith({
        where: {
          id: attachmentId,
          claimId: claim.id,
          uploadedById: caller.staffId,
          status: AttachmentStatus.PENDING,
          availableAt: null,
        },
        data: { status: AttachmentStatus.AVAILABLE, availableAt: instant },
      });
      expect(findUniqueOrThrow).toHaveBeenCalledWith({
        where: { id: attachmentId },
      });
      expect(lock.mock.invocationCallOrder[0]).toBeLessThan(
        findFirst.mock.invocationCallOrder[0]!,
      );
      expect(findFirst.mock.invocationCallOrder[0]).toBeLessThan(
        updateMany.mock.invocationCallOrder[0]!,
      );
      expect(updateMany.mock.invocationCallOrder[0]).toBeLessThan(
        findUniqueOrThrow.mock.invocationCallOrder[0]!,
      );
      expect(upload).not.toHaveBeenCalled();
    },
  );
  it.each([StaffRole.SUPPORT_STAFF, 'UNKNOWN'])(
    'denies %s before opening a transaction',
    async (role) => {
      await expect(
        service.finalizeAttachment(claim.id, attachmentId, {
          ...staff,
          role,
        } as StaffAccess),
      ).rejects.toMatchObject({ status: 403 });
      expect(transaction).not.toHaveBeenCalled();
      expect(lock).not.toHaveBeenCalled();
      expect(findFirst).not.toHaveBeenCalled();
      expectNoAttachmentWrites();
    },
  );
  it.each([
    new NotFoundException('Claim not found'),
    new ConflictException('Photos cannot be uploaded to resolved claims'),
  ])(
    'propagates a claim lock rejection without touching attachments: %s',
    async (failure) => {
      lock.mockRejectedValue(failure);
      await expect(
        service.finalizeAttachment(claim.id, attachmentId, staff),
      ).rejects.toBe(failure);
      expect(findFirst).not.toHaveBeenCalled();
      expectNoAttachmentWrites();
    },
  );
  it('returns generic 404 for missing, other-claim, or other-uploader metadata', async () => {
    findFirst.mockResolvedValue(null);
    await expect(
      service.finalizeAttachment(claim.id, attachmentId, staff),
    ).rejects.toMatchObject({ status: 404, message: 'Attachment not found' });
    expectNoAttachmentWrites();
  });
  it.each([AttachmentStatus.AVAILABLE, AttachmentStatus.CLEANUP_PENDING])(
    'rejects %s metadata without changing it',
    async (status) => {
      findFirst.mockResolvedValue({ id: attachmentId, status });
      await expect(
        service.finalizeAttachment(claim.id, attachmentId, staff),
      ).rejects.toMatchObject({
        status: 409,
        message: 'Attachment is no longer pending',
      });
      expectNoAttachmentWrites();
    },
  );
  it.each([0, 2])(
    'rejects an unexpected conditional update count of %s without returning success',
    async (count) => {
      updateMany.mockResolvedValue({ count });
      await expect(
        service.finalizeAttachment(claim.id, attachmentId, staff),
      ).rejects.toMatchObject({ status: 409 });
      expect(findUniqueOrThrow).not.toHaveBeenCalled();
    },
  );
  it.each(['transaction', 'read', 'update', 'final read'])(
    'rejects the transaction on a %s failure',
    async (stage) => {
      const failure = new Error('Fictional database failure');
      if (stage === 'transaction') transaction.mockRejectedValue(failure);
      if (stage === 'read') findFirst.mockRejectedValue(failure);
      if (stage === 'update') updateMany.mockRejectedValue(failure);
      if (stage === 'final read') findUniqueOrThrow.mockRejectedValue(failure);
      await expect(
        service.finalizeAttachment(claim.id, attachmentId, staff),
      ).rejects.toBe(failure);
      if (stage === 'read' || stage === 'transaction')
        expectNoAttachmentWrites();
      if (stage === 'update') expect(findUniqueOrThrow).not.toHaveBeenCalled();
      expect(upload).not.toHaveBeenCalled();
    },
  );
});
