import 'reflect-metadata';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import {
  ConflictException,
  ForbiddenException,
  Logger,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { AttachmentService } from '../src/attachments/attachment.service.js';
import type { AttachmentStorageService } from '../src/attachments/attachment-storage.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import type { Attachment } from '../src/generated/prisma/client.js';
import { AttachmentStatus, StaffRole } from '../src/generated/prisma/enums.js';

describe('Attachment upload orchestration', () => {
  const staff: StaffAccess = {
    staffId: '22222222-2222-4222-8222-222222222222',
    role: StaffRole.STORE_STAFF,
    storeIds: ['33333333-3333-4333-8333-333333333333'],
  };
  const pending: Attachment = {
    id: '44444444-4444-4444-8444-444444444444',
    claimId: '11111111-1111-4111-8111-111111111111',
    uploadedById: staff.staffId,
    bucket: 'fictional-photos',
    objectPath: 'claims/fictional-claim/fictional-photo.png',
    mimeType: 'image/png',
    sizeBytes: 3,
    status: AttachmentStatus.PENDING,
    availableAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const saved = {
    ...pending,
    status: AttachmentStatus.AVAILABLE,
    availableAt: new Date(),
  };
  const bytes = new Uint8Array([1, 2, 3]);
  const storageUpload = jest.fn<AttachmentStorageService['upload']>();
  let service: AttachmentService;
  let reserve: jest.SpiedFunction<AttachmentService['createPendingAttachment']>;
  let finalize: jest.SpiedFunction<AttachmentService['finalizeAttachment']>;
  let cleanup: jest.SpiedFunction<AttachmentService['markAttachForCleanup']>;
  let warn: jest.SpiedFunction<Logger['warn']>;
  beforeEach(() => {
    storageUpload.mockReset().mockResolvedValue(undefined);
    service = new AttachmentService({} as PrismaService, 'unused-default', {
      upload: storageUpload,
    } as unknown as AttachmentStorageService);
    reserve = jest
      .spyOn(service, 'createPendingAttachment')
      .mockResolvedValue({ attachment: pending, mimeType: 'image/png' });
    finalize = jest
      .spyOn(service, 'finalizeAttachment')
      .mockResolvedValue(saved);
    cleanup = jest
      .spyOn(service, 'markAttachForCleanup')
      .mockResolvedValue(true);
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('reserves, uploads using saved references, finalises, and returns the saved record', async () => {
    await expect(service.upload(pending.claimId, staff, bytes)).resolves.toBe(
      saved,
    );
    expect(reserve).toHaveBeenCalledWith(pending.claimId, bytes, staff);
    expect(storageUpload).toHaveBeenCalledWith(
      pending.bucket,
      pending.objectPath,
      bytes,
      'image/png',
    );
    expect(finalize).toHaveBeenCalledWith(pending.claimId, pending.id, staff);
    expect(reserve.mock.invocationCallOrder[0]).toBeLessThan(
      storageUpload.mock.invocationCallOrder[0]!,
    );
    expect(storageUpload.mock.invocationCallOrder[0]).toBeLessThan(
      finalize.mock.invocationCallOrder[0]!,
    );
    expect(cleanup).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });
  it('does not finalise until the upload confirms success', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    storageUpload.mockReturnValue(gate);
    const request = service.upload(pending.claimId, staff, bytes);
    await Promise.resolve();
    expect(storageUpload).toHaveBeenCalledTimes(1);
    expect(finalize).not.toHaveBeenCalled();
    release();
    await expect(request).resolves.toBe(saved);
  });
  it.each([
    new ForbiddenException(),
    new UnsupportedMediaTypeException(),
    new Error('Fictional reservation failure'),
  ])(
    'does not upload or mark cleanup when reservation fails: %s',
    async (failure) => {
      reserve.mockRejectedValue(failure);
      await expect(service.upload(pending.claimId, staff, bytes)).rejects.toBe(
        failure,
      );
      expect(storageUpload).not.toHaveBeenCalled();
      expect(finalize).not.toHaveBeenCalled();
      expect(cleanup).not.toHaveBeenCalled();
    },
  );
  it('marks failed uploads for cleanup and preserves the original error without retrying', async () => {
    const failure = new Error('Fictional upload failure');
    storageUpload.mockRejectedValue(failure);
    await expect(service.upload(pending.claimId, staff, bytes)).rejects.toBe(
      failure,
    );
    expect(finalize).not.toHaveBeenCalled();
    expect(cleanup).toHaveBeenCalledWith(pending.id);
    expect(storageUpload).toHaveBeenCalledTimes(1);
  });
  it('catches an asynchronous finalisation failure and marks the uploaded object for cleanup', async () => {
    const failure = new ConflictException('Claim resolved during upload');
    finalize.mockRejectedValue(failure);
    await expect(service.upload(pending.claimId, staff, bytes)).rejects.toBe(
      failure,
    );
    expect(cleanup).toHaveBeenCalledWith(pending.id);
    expect(finalize).toHaveBeenCalledTimes(1);
  });
  it.each(['upload', 'finalisation'])(
    'preserves the original %s failure when cleanup marking also fails',
    async (stage) => {
      const original = new Error('Fictional private provider details');
      const markingFailure = new Error('Fictional private database details');
      if (stage === 'upload') storageUpload.mockRejectedValue(original);
      else finalize.mockRejectedValue(original);
      cleanup.mockRejectedValue(markingFailure);
      await expect(service.upload(pending.claimId, staff, bytes)).rejects.toBe(
        original,
      );
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        'Unable to mark failed photo upload for cleanup',
      );
    },
  );
  it('preserves an uncertain finalisation failure when cleanup cannot claim an already available record', async () => {
    const failure = new Error('Fictional lost commit response');
    finalize.mockRejectedValue(failure);
    cleanup.mockResolvedValue(false);
    await expect(service.upload(pending.claimId, staff, bytes)).rejects.toBe(
      failure,
    );
    expect(cleanup).toHaveBeenCalledWith(pending.id);
    expect(warn).not.toHaveBeenCalled();
    expect(storageUpload).toHaveBeenCalledTimes(1);
  });
});
