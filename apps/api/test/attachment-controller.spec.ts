import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { Express } from 'express';
import { AttachmentController } from '../src/attachments/attachment.controller.js';
import type { AttachmentService } from '../src/attachments/attachment.service.js';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import type { StaffRequest } from '../src/auth/staff-request.js';
import { AttachmentStatus, StaffRole } from '../src/generated/prisma/enums.js';

describe('Attachment upload controller', () => {
  const claimId = '11111111-1111-4111-8111-111111111111';
  const staff: StaffAccess = {
    staffId: '22222222-2222-4222-8222-222222222222',
    role: StaffRole.STORE_STAFF,
    storeIds: ['33333333-3333-4333-8333-333333333333'],
  };
  const request = { staff } as StaffRequest;
  const file = {
    buffer: Buffer.from('fictional photo bytes'),
    mimetype: 'untrusted/browser-type',
    originalname: 'untrusted-name.exe',
  } as Express.Multer.File;
  const attachment = {
    id: '44444444-4444-4444-8444-444444444444',
    claimId,
    uploadedById: staff.staffId,
    bucket: 'fictional-private-bucket',
    objectPath: 'claims/fictional/internal.png',
    mimeType: 'image/png',
    sizeBytes: file.buffer.length,
    status: AttachmentStatus.AVAILABLE,
    availableAt: new Date('2026-12-08T04:00:00Z'),
    createdAt: new Date('2026-12-08T03:59:59Z'),
    updatedAt: new Date('2026-12-08T04:00:00Z'),
  };
  const upload = jest.fn<AttachmentService['upload']>();
  const access = jest.fn<AttachmentService['createPhotoAccessUrl']>();
  const list = jest.fn<AttachmentService['listClaimAttachments']>();
  const controller = new AttachmentController({
    upload,
    createPhotoAccessUrl: access,
    listClaimAttachments: list,
  } as unknown as AttachmentService);

  beforeEach(() => {
    upload.mockReset().mockResolvedValue(attachment);
    access.mockReset();
    list.mockReset();
  });

  it('rejects missing staff before listing attachments', async () => {
    await expect(
      controller.list(claimId, {} as StaffRequest),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(list).not.toHaveBeenCalled();
  });

  it('rejects missing staff before delegating photo URL creation', async () => {
    await expect(
      controller.createPhotoAccessUrl(
        claimId,
        attachment.id,
        {} as StaffRequest,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(access).not.toHaveBeenCalled();
  });

  it('forwards verified staff and raw bytes, returning only public metadata', async () => {
    await expect(controller.upload(claimId, request, file)).resolves.toEqual({
      id: attachment.id,
      claimId,
      mimeType: 'image/png',
      sizeBytes: file.buffer.length,
      createdAt: '2026-12-08T03:59:59.000Z',
    });
    expect(upload).toHaveBeenCalledTimes(1);
    expect(upload).toHaveBeenCalledWith(claimId, staff, file.buffer);
  });

  it('rejects missing staff before checking the file or invoking the service', async () => {
    await expect(
      controller.upload(claimId, {} as StaffRequest, undefined),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(upload).not.toHaveBeenCalled();
  });

  it('rejects a missing photo without invoking the service', async () => {
    const pending = controller.upload(claimId, request, undefined);
    await expect(pending).rejects.toBeInstanceOf(BadRequestException);
    await expect(pending).rejects.toThrow('A photo is required');
    expect(upload).not.toHaveBeenCalled();
  });

  it.each([
    new ForbiddenException(),
    new NotFoundException(),
    new ConflictException(),
    new UnsupportedMediaTypeException(),
    new ServiceUnavailableException(),
    new Error('Fictional unexpected failure'),
  ])(
    'preserves service failure without returning success: %s',
    async (failure) => {
      upload.mockRejectedValue(failure);
      await expect(controller.upload(claimId, request, file)).rejects.toBe(
        failure,
      );
      expect(upload).toHaveBeenCalledTimes(1);
    },
  );
});
