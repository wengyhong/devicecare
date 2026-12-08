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
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import { AttachmentService } from '../src/attachments/attachment.service.js';
import type { AttachmentStorageService } from '../src/attachments/attachment-storage.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import { StaffRole } from '../src/generated/prisma/enums.js';

describe('Authorised photo access URL orchestration', () => {
  const claimId = '11111111-1111-4111-8111-111111111111';
  const attachment = {
    id: '22222222-2222-4222-8222-222222222222',
    bucket: 'fictional-saved-bucket',
    objectPath: 'claims/fictional/saved-photo.png',
  };
  const staff: StaffAccess = {
    staffId: 'fictional-staff',
    role: StaffRole.ADMIN,
    storeIds: [],
  };
  const url = 'https://example.invalid/fictional-photo?token=fictional';
  const sign = jest.fn<AttachmentStorageService['createSignedUrl']>();
  let service: AttachmentService;
  let lookup: jest.SpiedFunction<AttachmentService['findAttachmentForRead']>;

  beforeEach(() => {
    sign.mockReset().mockResolvedValue(url);
    service = new AttachmentService(
      {} as PrismaService,
      'fictional-current-config-bucket',
      { createSignedUrl: sign } as unknown as AttachmentStorageService,
    );
    lookup = jest
      .spyOn(service, 'findAttachmentForRead')
      .mockResolvedValue(attachment);
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('authorises the supplied claim and attachment, signs saved metadata, and returns the lifetime', async () => {
    await expect(
      service.createPhotoAccessUrl(claimId, attachment.id, staff),
    ).resolves.toEqual({ url, expiresInSeconds: 60 });
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(lookup).toHaveBeenCalledWith(claimId, attachment.id, staff);
    expect(sign).toHaveBeenCalledTimes(1);
    expect(sign).toHaveBeenCalledWith(attachment.bucket, attachment.objectPath);
  });

  it('does not contact Storage until authorisation has completed', async () => {
    let release!: (result: typeof attachment) => void;
    lookup.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    const pending = service.createPhotoAccessUrl(claimId, attachment.id, staff);
    await Promise.resolve();
    expect(sign).not.toHaveBeenCalled();
    release(attachment);
    await expect(pending).resolves.toEqual({ url, expiresInSeconds: 60 });
    expect(sign).toHaveBeenCalledTimes(1);
  });

  it.each([
    new ForbiddenException(),
    new NotFoundException('Attachment not found'),
    new Error('Fictional database failure'),
  ])(
    'preserves lookup failure without contacting Storage: %s',
    async (failure) => {
      lookup.mockRejectedValue(failure);
      await expect(
        service.createPhotoAccessUrl(claimId, attachment.id, staff),
      ).rejects.toBe(failure);
      expect(sign).not.toHaveBeenCalled();
    },
  );

  it('preserves signing failure without retrying', async () => {
    const failure = new ServiceUnavailableException(
      'Unable to create photo access URL',
    );
    sign.mockRejectedValue(failure);
    await expect(
      service.createPhotoAccessUrl(claimId, attachment.id, staff),
    ).rejects.toBe(failure);
    expect(sign).toHaveBeenCalledTimes(1);
  });

  it('waits for signing to finish before returning the response', async () => {
    let release!: (value: string) => void;
    let signalStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      signalStarted = resolve;
    });
    sign.mockImplementation(() => {
      signalStarted();
      return new Promise<string>((resolve) => {
        release = resolve;
      });
    });
    let settled = false;
    const pending = service
      .createPhotoAccessUrl(claimId, attachment.id, staff)
      .then((result) => {
        settled = true;
        return result;
      });
    await started;
    expect(settled).toBe(false);
    release(url);
    await expect(pending).resolves.toEqual({ url, expiresInSeconds: 60 });
  });
});
