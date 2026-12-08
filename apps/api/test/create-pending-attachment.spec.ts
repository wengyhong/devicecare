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
import { MAX_ATTACHMENT_BYTES } from '../src/attachments/attachment-policy.js';
import type { StaffAccess } from '../src/auth/staff-access.service.js';
import { PrismaService } from '../src/database/prisma.service.js';
import type { Attachment } from '../src/generated/prisma/client.js';
import {
  AttachmentStatus,
  ClaimStatus,
  StaffRole,
} from '../src/generated/prisma/enums.js';

describe('Pending attachment reservation', () => {
  const claim = {
    id: '11111111-1111-4111-8111-111111111111',
    status: ClaimStatus.SUBMITTED as ClaimStatus,
  };
  const staff: StaffAccess = {
    staffId: '22222222-2222-4222-8222-222222222222',
    role: StaffRole.STORE_STAFF,
    storeIds: ['33333333-3333-4333-8333-333333333333'],
  };
  const bucket = 'fictional-configured-photos';
  const jpeg = Buffer.from([255, 216, 255, 224, 0, 16, 74, 70, 73, 70, 0]);
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf1sAAAAASUVORK5CYII=',
    'base64',
  );
  const webp = Buffer.from(
    'UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA',
    'base64',
  );
  type CreateData = Pick<
    Attachment,
    | 'id'
    | 'claimId'
    | 'uploadedById'
    | 'bucket'
    | 'objectPath'
    | 'mimeType'
    | 'sizeBytes'
  >;
  const findFirst = jest.fn<(query: unknown) => Promise<typeof claim | null>>();
  const create =
    jest.fn<(query: { data: CreateData }) => Promise<Attachment>>();
  const upload = jest.fn<() => Promise<void>>();
  let module: TestingModule | undefined;
  let service: AttachmentService;

  beforeEach(async () => {
    module = undefined;
    findFirst.mockReset().mockResolvedValue(claim);
    create.mockReset().mockImplementation(async ({ data }) => ({
      ...data,
      status: AttachmentStatus.PENDING,
      availableAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
    upload.mockReset();
    module = await Test.createTestingModule({
      providers: [
        AttachmentService,
        { provide: STORAGE_BUCKET, useValue: bucket },
        { provide: AttachmentStorageService, useValue: { upload } },
        {
          provide: PrismaService,
          useValue: { claim: { findFirst }, attachment: { create } },
        },
      ],
    }).compile();
    service = module.get(AttachmentService);
  });
  afterEach(async () => {
    try {
      expect(upload).not.toHaveBeenCalled();
    } finally {
      await module?.close();
    }
  });

  it.each([
    { mime: 'image/jpeg', extension: 'jpg', bytes: jpeg },
    { mime: 'image/png', extension: 'png', bytes: png },
    { mime: 'image/webp', extension: 'webp', bytes: webp },
  ])(
    'reserves detected $mime with generated references and server-owned metadata',
    async ({ mime, extension, bytes }) => {
      const result = await service.createPendingAttachment(
        claim.id,
        bytes,
        staff,
      );
      expect(result.mimeType).toBe(mime);
      expect(create).toHaveBeenCalledTimes(1);
      expect(create).toHaveBeenCalledWith({
        data: {
          id: result.attachment.id,
          claimId: claim.id,
          uploadedById: staff.staffId,
          bucket,
          objectPath: `claims/${claim.id}/${result.attachment.id}.${extension}`,
          mimeType: mime,
          sizeBytes: bytes.byteLength,
        },
      });
      expect(findFirst.mock.invocationCallOrder[0]).toBeLessThan(
        create.mock.invocationCallOrder[0]!,
      );
      expect(result.attachment.status).toBe(AttachmentStatus.PENDING);
      expect(result.attachment.availableAt).toBeNull();
    },
  );

  it.each([StaffRole.SUPPORT_STAFF, 'UNKNOWN'])(
    'denies %s before reading files or writing metadata',
    async (role) => {
      await expect(
        service.createPendingAttachment(claim.id, new Uint8Array(), {
          ...staff,
          role,
        } as StaffAccess),
      ).rejects.toMatchObject({ status: 403 });
      expect(findFirst).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    },
  );
  it('returns 404 for an inaccessible claim before validating empty input', async () => {
    findFirst.mockResolvedValue(null);
    await expect(
      service.createPendingAttachment(claim.id, new Uint8Array(), staff),
    ).rejects.toMatchObject({ status: 404, message: 'Claim not found' });
    expect(create).not.toHaveBeenCalled();
  });
  it('rejects Resolved before validating empty input or creating metadata', async () => {
    findFirst.mockResolvedValue({ ...claim, status: ClaimStatus.RESOLVED });
    await expect(
      service.createPendingAttachment(claim.id, new Uint8Array(), staff),
    ).rejects.toMatchObject({ status: 409 });
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    { name: 'empty', bytes: new Uint8Array(), status: 400 },
    {
      name: 'oversized',
      bytes: new Uint8Array(MAX_ATTACHMENT_BYTES + 1),
      status: 413,
    },
    {
      name: 'unsupported GIF',
      bytes: Buffer.from('GIF89a\x01\x00\x01\x00'),
      status: 415,
    },
    {
      name: 'unidentified text',
      bytes: Buffer.from('Fictional non-image'),
      status: 415,
    },
  ])('does not reserve metadata for $name data', async ({ bytes, status }) => {
    await expect(
      service.createPendingAttachment(claim.id, bytes, staff),
    ).rejects.toMatchObject({ status });
    expect(create).not.toHaveBeenCalled();
  });

  it('propagates a claim lookup failure without creating metadata', async () => {
    const failure = new Error('Fictional lookup failure');
    findFirst.mockRejectedValue(failure);
    await expect(
      service.createPendingAttachment(claim.id, jpeg, staff),
    ).rejects.toBe(failure);
    expect(create).not.toHaveBeenCalled();
  });
  it('propagates metadata failure without attempting a Storage upload', async () => {
    const failure = new Error('Fictional metadata failure');
    create.mockRejectedValue(failure);
    await expect(
      service.createPendingAttachment(claim.id, jpeg, staff),
    ).rejects.toBe(failure);
    expect(create).toHaveBeenCalledTimes(1);
  });
  it('reserves distinct references for repeated valid photos', async () => {
    const first = await service.createPendingAttachment(claim.id, png, staff);
    const second = await service.createPendingAttachment(claim.id, png, staff);
    expect(second.attachment.id).not.toBe(first.attachment.id);
    expect(second.attachment.objectPath).not.toBe(first.attachment.objectPath);
  });
});
