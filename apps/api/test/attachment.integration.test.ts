import { randomUUID } from 'node:crypto';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../src/database/prisma.service.js';
import { AttachmentService } from '../src/attachments/attachment.service.js';
import { AttachmentStorageService } from '../src/attachments/attachment-storage.service.js';
import {
  ATTACHMENT_CLEANUP_BATCH_SIZE,
  ATTACHMENT_CLEANUP_GRACE_MS,
} from '../src/attachments/attachment-policy.js';
import {
  AttachmentStatus,
  ClaimStatus,
  ClaimType,
  StaffRole,
} from '../src/generated/prisma/enums.js';
import { loadTestDatabaseUrl } from './helpers/test-database.js';

describe('Attachment metadata database constraints', () => {
  let prisma: PrismaService;
  let storeId: string;
  let deviceId: string;
  let purchaseId: string;
  let staffIds: string[] = [];
  let claimIds: string[] = [];
  let data: {
    claimId: string;
    uploadedById: string;
    bucket: string;
    objectPath: string;
    mimeType: string;
    sizeBytes: number;
  };
  const availableAt = new Date('2026-12-07T04:00:00.123Z');

  beforeAll(async () => {
    prisma = new PrismaService(loadTestDatabaseUrl());
    await prisma.$connect();
  });
  beforeEach(async () => {
    staffIds = [randomUUID(), randomUUID()];
    claimIds = [randomUUID(), randomUUID()];
    storeId = randomUUID();
    deviceId = randomUUID();
    purchaseId = randomUUID();
    await prisma.store.create({
      data: {
        id: storeId,
        code: `T-${randomUUID().slice(0, 8)}`,
        name: 'Fictional Attachment Store',
      },
    });
    await prisma.staffProfile.createMany({
      data: staffIds.map((id) => ({
        id,
        authUserId: randomUUID(),
        role: StaffRole.STORE_STAFF,
        displayName: 'Fictional Photo Uploader',
      })),
    });
    await prisma.device.create({
      data: {
        id: deviceId,
        serialNumber: `PHOTO-${randomUUID()}`,
        brand: 'Fictional Devices',
        modelName: 'Photo Demo',
      },
    });
    await prisma.purchaseRecord.create({
      data: {
        id: purchaseId,
        deviceId,
        storeId,
        purchasedOn: new Date('2026-12-01T00:00:00Z'),
        warrantyMonths: 12,
      },
    });
    await prisma.claim.createMany({
      data: claimIds.map((id) => ({
        id,
        purchaseRecordId: purchaseId,
        submittedById: staffIds[0],
        type: ClaimType.WARRANTY,
        description: 'Fictional attachment test claim.',
      })),
    });
    data = {
      claimId: claimIds[0],
      uploadedById: staffIds[1],
      bucket: 'fictional-claim-photos',
      objectPath: `claims/${claimIds[0]}/${randomUUID()}.png`,
      mimeType: 'image/png',
      sizeBytes: 128,
    };
  });
  afterEach(async () => {
    await prisma.attachment.deleteMany({
      where: {
        OR: [{ claimId: { in: claimIds } }, { uploadedById: { in: staffIds } }],
      },
    });
    await prisma.claim.deleteMany({ where: { id: { in: claimIds } } });
    await prisma.purchaseRecord.deleteMany({ where: { id: purchaseId } });
    await prisma.device.deleteMany({ where: { id: deviceId } });
    await prisma.staffProfile.deleteMany({ where: { id: { in: staffIds } } });
    await prisma.store.deleteMany({ where: { id: storeId } });
  });
  afterAll(async () => {
    await prisma?.$disconnect();
  });

  describe('Authorised attachment lists with PostgreSQL', () => {
    function listingService() {
      return new AttachmentService(
        prisma,
        'fictional-photos',
        new AttachmentStorageService(null),
      );
    }

    it.each([
      StaffRole.ADMIN,
      StaffRole.STORE_STAFF,
      StaffRole.SUPPORT_STAFF,
      StaffRole.WAREHOUSE_STAFF,
    ])('lists available metadata for permitted %s', async (role) => {
      if (role === StaffRole.WAREHOUSE_STAFF) {
        await prisma.claim.update({
          where: { id: claimIds[0] },
          data: { assignedAssessorId: staffIds[0] },
        });
      }
      const photo = await prisma.attachment.create({
        data: { ...data, status: AttachmentStatus.AVAILABLE, availableAt },
      });
      await expect(
        listingService().listClaimAttachments(claimIds[0], {
          staffId: staffIds[0],
          role,
          storeIds: [storeId],
        }),
      ).resolves.toEqual([
        {
          id: photo.id,
          mimeType: photo.mimeType,
          sizeBytes: photo.sizeBytes,
          createdAt: photo.createdAt,
        },
      ]);
    });

    it('returns an empty list for a permitted claim without photos', async () => {
      await expect(
        listingService().listClaimAttachments(claimIds[0], {
          staffId: staffIds[0],
          role: StaffRole.STORE_STAFF,
          storeIds: [storeId],
        }),
      ).resolves.toEqual([]);
    });

    it.each([StaffRole.STORE_STAFF, StaffRole.SUPPORT_STAFF])(
      'denies cross-store and unassigned-store listings for %s even with no photos',
      async (role) => {
        for (const storeIds of [[randomUUID()], []]) {
          await expect(
            listingService().listClaimAttachments(claimIds[0], {
              staffId: staffIds[0],
              role,
              storeIds,
            }),
          ).rejects.toMatchObject({ status: 404, message: 'Claim not found' });
        }
      },
    );

    it('denies unassigned and differently assigned warehouse staff', async () => {
      const staff = {
        staffId: staffIds[0],
        role: StaffRole.WAREHOUSE_STAFF,
        storeIds: [storeId],
      };
      await expect(
        listingService().listClaimAttachments(claimIds[0], staff),
      ).rejects.toMatchObject({ status: 404 });
      await prisma.claim.update({
        where: { id: claimIds[0] },
        data: { assignedAssessorId: staffIds[1] },
      });
      await expect(
        listingService().listClaimAttachments(claimIds[0], staff),
      ).rejects.toMatchObject({ status: 404 });
    });

    it('returns not found for a nonexistent claim even for an admin', async () => {
      await expect(
        listingService().listClaimAttachments(randomUUID(), {
          staffId: staffIds[0],
          role: StaffRole.ADMIN,
          storeIds: [],
        }),
      ).rejects.toMatchObject({ status: 404, message: 'Claim not found' });
    });

    it('excludes other claims and unavailable photos, ordering newest first with descending ID ties', async () => {
      const time = new Date('2026-12-08T04:00:00Z');
      const prefix = randomUUID().slice(0, 24);
      const ids = [1, 2, 3].map(
        (number) => `${prefix}${number.toString(16).padStart(12, '0')}`,
      );
      for (const [index, id] of ids.entries()) {
        await prisma.attachment.create({
          data: {
            ...data,
            id,
            objectPath: `${data.objectPath}-${id}`,
            status: AttachmentStatus.AVAILABLE,
            availableAt,
            createdAt: index === 0 ? new Date(time.getTime() - 1) : time,
          },
        });
      }
      await prisma.attachment.createMany({
        data: [
          { ...data, objectPath: `${data.objectPath}-pending` },
          {
            ...data,
            objectPath: `${data.objectPath}-cleanup`,
            status: AttachmentStatus.CLEANUP_PENDING,
          },
          {
            ...data,
            claimId: claimIds[1],
            objectPath: `${data.objectPath}-other`,
            status: AttachmentStatus.AVAILABLE,
            availableAt,
          },
        ],
      });
      const result = await listingService().listClaimAttachments(claimIds[0], {
        staffId: staffIds[0],
        role: StaffRole.ADMIN,
        storeIds: [],
      });
      expect(result.map((photo) => photo.id)).toEqual([ids[2], ids[1], ids[0]]);
      expect(Object.keys(result[0]).sort()).toEqual([
        'createdAt',
        'id',
        'mimeType',
        'sizeBytes',
      ]);
    });

    it('lists photos on resolved claims for permitted support staff', async () => {
      const photo = await prisma.attachment.create({
        data: { ...data, status: AttachmentStatus.AVAILABLE, availableAt },
      });
      await prisma.claim.update({
        where: { id: claimIds[0] },
        data: { status: ClaimStatus.RESOLVED, resolvedAt: new Date() },
      });
      await expect(
        listingService().listClaimAttachments(claimIds[0], {
          staffId: staffIds[0],
          role: StaffRole.SUPPORT_STAFF,
          storeIds: [storeId],
        }),
      ).resolves.toEqual([
        {
          id: photo.id,
          mimeType: photo.mimeType,
          sizeBytes: photo.sizeBytes,
          createdAt: photo.createdAt,
        },
      ]);
    });
  });

  describe('Authorised attachment reads with PostgreSQL', () => {
    function reader() {
      return new AttachmentService(
        prisma,
        'fictional-unused-bucket',
        new AttachmentStorageService(null),
      );
    }

    it.each([
      StaffRole.ADMIN,
      StaffRole.STORE_STAFF,
      StaffRole.SUPPORT_STAFF,
      StaffRole.WAREHOUSE_STAFF,
    ])(
      'allows an available photo in the permitted claim scope for %s',
      async (role) => {
        if (role === StaffRole.WAREHOUSE_STAFF) {
          await prisma.claim.update({
            where: { id: claimIds[0] },
            data: { assignedAssessorId: staffIds[0] },
          });
        }
        const attachment = await prisma.attachment.create({
          data: { ...data, status: AttachmentStatus.AVAILABLE, availableAt },
        });
        await expect(
          reader().findAttachmentForRead(claimIds[0], attachment.id, {
            staffId: staffIds[0],
            role,
            storeIds:
              role === StaffRole.ADMIN || role === StaffRole.WAREHOUSE_STAFF
                ? []
                : [storeId],
          }),
        ).resolves.toEqual({
          id: attachment.id,
          bucket: data.bucket,
          objectPath: data.objectPath,
        });
      },
    );

    it.each([StaffRole.STORE_STAFF, StaffRole.SUPPORT_STAFF])(
      'denies another store and missing assignments for %s',
      async (role) => {
        const attachment = await prisma.attachment.create({
          data: { ...data, status: AttachmentStatus.AVAILABLE, availableAt },
        });
        for (const storeIds of [[randomUUID()], []]) {
          await expect(
            reader().findAttachmentForRead(claimIds[0], attachment.id, {
              staffId: staffIds[0],
              role,
              storeIds,
            }),
          ).rejects.toMatchObject({
            status: 404,
            message: 'Attachment not found',
          });
        }
      },
    );

    it('denies warehouse staff when the claim is unassigned or assigned to someone else', async () => {
      const attachment = await prisma.attachment.create({
        data: { ...data, status: AttachmentStatus.AVAILABLE, availableAt },
      });
      const staff = {
        staffId: staffIds[0],
        role: StaffRole.WAREHOUSE_STAFF,
        storeIds: [storeId],
      };
      await expect(
        reader().findAttachmentForRead(claimIds[0], attachment.id, staff),
      ).rejects.toMatchObject({ status: 404 });
      await prisma.claim.update({
        where: { id: claimIds[0] },
        data: { assignedAssessorId: staffIds[1] },
      });
      await expect(
        reader().findAttachmentForRead(claimIds[0], attachment.id, staff),
      ).rejects.toMatchObject({ status: 404 });
    });

    it.each([AttachmentStatus.PENDING, AttachmentStatus.CLEANUP_PENDING])(
      'hides %s photos even from admins',
      async (status) => {
        const attachment = await prisma.attachment.create({
          data: { ...data, status },
        });
        await expect(
          reader().findAttachmentForRead(claimIds[0], attachment.id, {
            staffId: staffIds[0],
            role: StaffRole.ADMIN,
            storeIds: [],
          }),
        ).rejects.toMatchObject({
          status: 404,
          message: 'Attachment not found',
        });
      },
    );

    it('allows permitted support staff to view photos after claim resolution', async () => {
      const attachment = await prisma.attachment.create({
        data: { ...data, status: AttachmentStatus.AVAILABLE, availableAt },
      });
      await prisma.claim.update({
        where: { id: claimIds[0] },
        data: { status: ClaimStatus.RESOLVED, resolvedAt: new Date() },
      });
      await expect(
        reader().findAttachmentForRead(claimIds[0], attachment.id, {
          staffId: staffIds[0],
          role: StaffRole.SUPPORT_STAFF,
          storeIds: [storeId],
        }),
      ).resolves.toEqual({
        id: attachment.id,
        bucket: data.bucket,
        objectPath: data.objectPath,
      });
    });

    it('rejects a photo belonging to a different claim even for an admin', async () => {
      const attachment = await prisma.attachment.create({
        data: { ...data, status: AttachmentStatus.AVAILABLE, availableAt },
      });
      await expect(
        reader().findAttachmentForRead(claimIds[1], attachment.id, {
          staffId: staffIds[0],
          role: StaffRole.ADMIN,
          storeIds: [],
        }),
      ).rejects.toMatchObject({ status: 404, message: 'Attachment not found' });
    });

    it('returns the same not-found response for nonexistent attachments and claims', async () => {
      const attachment = await prisma.attachment.create({
        data: { ...data, status: AttachmentStatus.AVAILABLE, availableAt },
      });
      const staff = {
        staffId: staffIds[0],
        role: StaffRole.ADMIN,
        storeIds: [],
      };
      await expect(
        reader().findAttachmentForRead(claimIds[0], randomUUID(), staff),
      ).rejects.toMatchObject({ status: 404, message: 'Attachment not found' });
      await expect(
        reader().findAttachmentForRead(randomUUID(), attachment.id, staff),
      ).rejects.toMatchObject({ status: 404, message: 'Attachment not found' });
    });
  });

  describe('Cleanup batch runner with PostgreSQL and mocked Storage', () => {
    it('continues after failure, reports mixed outcomes, and retries retained failures later', async () => {
      const now = new Date();
      const cutoff = new Date(now.getTime() - ATTACHMENT_CLEANUP_GRACE_MS);
      const failed = await prisma.attachment.create({
        data: {
          ...data,
          objectPath: `${data.objectPath}-failed`,
          status: AttachmentStatus.CLEANUP_PENDING,
          updatedAt: new Date(cutoff.getTime() - 3),
        },
      });
      const cleaned = await prisma.attachment.create({
        data: {
          ...data,
          objectPath: `${data.objectPath}-cleaned`,
          status: AttachmentStatus.CLEANUP_PENDING,
          updatedAt: new Date(cutoff.getTime() - 2),
        },
      });
      const skipped = await prisma.attachment.create({
        data: {
          ...data,
          objectPath: `${data.objectPath}-skipped`,
          status: AttachmentStatus.CLEANUP_PENDING,
          updatedAt: new Date(cutoff.getTime() - 1),
        },
      });
      const stale = await prisma.attachment.create({
        data: {
          ...data,
          objectPath: `${data.objectPath}-stale`,
          updatedAt: cutoff,
        },
      });
      const remove = jest
        .fn<AttachmentStorageService['remove']>()
        .mockImplementation(async (_bucket, path) => {
          if (path === failed.objectPath)
            throw new Error('Fictional private provider details');
          if (path === skipped.objectPath)
            await prisma.attachment.update({
              where: { id: skipped.id },
              data: { updatedAt: now },
            });
        });
      const service = new AttachmentService(prisma, data.bucket, {
        remove,
      } as unknown as AttachmentStorageService);
      const warn = jest
        .spyOn(Logger.prototype, 'warn')
        .mockImplementation(() => {});
      try {
        await expect(service.runCleanupBatch(now)).resolves.toEqual({
          marked: 1,
          cleaned: 1,
          skipped: 1,
          failed: 1,
        });
        expect(remove.mock.calls.map((call) => call[1])).toEqual([
          failed.objectPath,
          cleaned.objectPath,
          skipped.objectPath,
        ]);
        expect(
          await prisma.attachment.findUnique({ where: { id: cleaned.id } }),
        ).toBeNull();
        expect(
          await prisma.attachment.findUniqueOrThrow({
            where: { id: stale.id },
          }),
        ).toMatchObject({ status: AttachmentStatus.CLEANUP_PENDING });
        expect(warn).toHaveBeenCalledWith(
          `Unable to clean attachment ${failed.id}`,
        );
        remove.mockResolvedValue(undefined);
        await expect(service.runCleanupBatch(now)).resolves.toEqual({
          marked: 0,
          cleaned: 1,
          skipped: 0,
          failed: 0,
        });
        expect(
          await prisma.attachment.findUnique({ where: { id: failed.id } }),
        ).toBeNull();
      } finally {
        warn.mockRestore();
      }
    });
    it('processes only one bounded batch and leaves overflow for a later run', async () => {
      const now = new Date();
      const old = new Date(now.getTime() - ATTACHMENT_CLEANUP_GRACE_MS);
      await prisma.attachment.createMany({
        data: Array.from(
          { length: ATTACHMENT_CLEANUP_BATCH_SIZE + 3 },
          (_, index) => ({
            ...data,
            objectPath: `${data.objectPath}-${index}`,
            status: AttachmentStatus.CLEANUP_PENDING,
            updatedAt: old,
          }),
        ),
      });
      const remove = jest
        .fn<AttachmentStorageService['remove']>()
        .mockResolvedValue(undefined);
      const service = new AttachmentService(prisma, data.bucket, {
        remove,
      } as unknown as AttachmentStorageService);
      await expect(service.runCleanupBatch(now)).resolves.toEqual({
        marked: 0,
        cleaned: ATTACHMENT_CLEANUP_BATCH_SIZE,
        skipped: 0,
        failed: 0,
      });
      expect(
        await prisma.attachment.count({ where: { claimId: data.claimId } }),
      ).toBe(3);
      await expect(service.runCleanupBatch(now)).resolves.toEqual({
        marked: 0,
        cleaned: 3,
        skipped: 0,
        failed: 0,
      });
      expect(remove).toHaveBeenCalledTimes(ATTACHMENT_CLEANUP_BATCH_SIZE + 3);
    });
  });

  describe('Cleanup batch selection with PostgreSQL', () => {
    function service() {
      return new AttachmentService(
        prisma,
        data.bucket,
        new AttachmentStorageService(null),
      );
    }
    it('limits the batch and orders equal timestamps by ID independently of insertion order', async () => {
      const now = new Date();
      const cutoff = new Date(now.getTime() - ATTACHMENT_CLEANUP_GRACE_MS);
      const prefix = randomUUID().slice(0, 24);
      const ids = Array.from(
        { length: ATTACHMENT_CLEANUP_BATCH_SIZE + 3 },
        (_, index) => `${prefix}${(index + 1).toString(16).padStart(12, '0')}`,
      );
      await prisma.attachment.createMany({
        data: [...ids].reverse().map((id) => ({
          ...data,
          id,
          objectPath: `claims/${data.claimId}/${id}.png`,
          status: AttachmentStatus.CLEANUP_PENDING,
          updatedAt: cutoff,
        })),
      });
      await expect(service().findAttachmentsForCleanup(now)).resolves.toEqual(
        ids.slice(0, ATTACHMENT_CLEANUP_BATCH_SIZE).map((id) => ({ id })),
      );
    });
    it('selects oldest eligible cleanup records and excludes recent, Pending, and Available records', async () => {
      const now = new Date();
      const cutoff = new Date(now.getTime() - ATTACHMENT_CLEANUP_GRACE_MS);
      const boundary = await prisma.attachment.create({
        data: {
          ...data,
          objectPath: `${data.objectPath}-boundary`,
          status: AttachmentStatus.CLEANUP_PENDING,
          updatedAt: cutoff,
        },
      });
      const older = await prisma.attachment.create({
        data: {
          ...data,
          objectPath: `${data.objectPath}-older`,
          status: AttachmentStatus.CLEANUP_PENDING,
          updatedAt: new Date(cutoff.getTime() - 1),
        },
      });
      await prisma.attachment.createMany({
        data: [
          {
            ...data,
            objectPath: `${data.objectPath}-recent`,
            status: AttachmentStatus.CLEANUP_PENDING,
            updatedAt: new Date(cutoff.getTime() + 1),
          },
          {
            ...data,
            objectPath: `${data.objectPath}-pending`,
            status: AttachmentStatus.PENDING,
            updatedAt: cutoff,
          },
          {
            ...data,
            objectPath: `${data.objectPath}-available`,
            status: AttachmentStatus.AVAILABLE,
            availableAt,
            updatedAt: cutoff,
          },
        ],
      });
      await expect(service().findAttachmentsForCleanup(now)).resolves.toEqual([
        { id: older.id },
        { id: boundary.id },
      ]);
    });
    it('returns no candidates when no metadata exists', async () => {
      await expect(service().findAttachmentsForCleanup()).resolves.toEqual([]);
    });
  });

  describe('Stale Pending recovery with PostgreSQL', () => {
    function recoveryService(
      remove = jest
        .fn<AttachmentStorageService['remove']>()
        .mockResolvedValue(undefined),
    ) {
      return new AttachmentService(prisma, data.bucket, {
        remove,
      } as unknown as AttachmentStorageService);
    }
    it.each([
      { offset: -1, eligible: true },
      { offset: 0, eligible: true },
      { offset: 1, eligible: false },
    ])(
      'marks Pending at cutoff offset $offset ms without refreshing it on repeat calls',
      async ({ offset, eligible }) => {
        const now = new Date();
        const cutoff = new Date(now.getTime() - ATTACHMENT_CLEANUP_GRACE_MS);
        const original = await prisma.attachment.create({
          data: { ...data, updatedAt: new Date(cutoff.getTime() + offset) },
        });
        const service = recoveryService();
        await expect(service.markStaleAttachmentsForCleanup(now)).resolves.toBe(
          eligible ? 1 : 0,
        );
        const stored = await prisma.attachment.findUniqueOrThrow({
          where: { id: original.id },
        });
        if (eligible) {
          expect(stored.status).toBe(AttachmentStatus.CLEANUP_PENDING);
          expect(stored.updatedAt.getTime()).toBeGreaterThan(cutoff.getTime());
        } else expect(stored).toEqual(original);
        await expect(service.markStaleAttachmentsForCleanup(now)).resolves.toBe(
          0,
        );
        expect(
          await prisma.attachment.findUniqueOrThrow({
            where: { id: original.id },
          }),
        ).toEqual(stored);
      },
    );
    it.each([AttachmentStatus.AVAILABLE, AttachmentStatus.CLEANUP_PENDING])(
      'does not modify old %s metadata',
      async (status) => {
        const now = new Date();
        const original = await prisma.attachment.create({
          data: {
            ...data,
            status,
            availableAt:
              status === AttachmentStatus.AVAILABLE ? availableAt : null,
            updatedAt: new Date(now.getTime() - ATTACHMENT_CLEANUP_GRACE_MS),
          },
        });
        await expect(
          recoveryService().markStaleAttachmentsForCleanup(now),
        ).resolves.toBe(0);
        expect(
          await prisma.attachment.findUniqueOrThrow({
            where: { id: original.id },
          }),
        ).toEqual(original);
      },
    );
    it('marks only stale Pending records in a mixed batch and returns their count', async () => {
      const now = new Date();
      const old = new Date(now.getTime() - ATTACHMENT_CLEANUP_GRACE_MS);
      const first = await prisma.attachment.create({
        data: { ...data, updatedAt: old },
      });
      const second = await prisma.attachment.create({
        data: {
          ...data,
          objectPath: `${data.objectPath}-second`,
          updatedAt: old,
        },
      });
      const recent = await prisma.attachment.create({
        data: {
          ...data,
          objectPath: `${data.objectPath}-recent`,
          updatedAt: now,
        },
      });
      const available = await prisma.attachment.create({
        data: {
          ...data,
          objectPath: `${data.objectPath}-available`,
          status: AttachmentStatus.AVAILABLE,
          availableAt,
          updatedAt: old,
        },
      });
      await expect(
        recoveryService().markStaleAttachmentsForCleanup(now),
      ).resolves.toBe(2);
      expect(
        await prisma.attachment.count({
          where: {
            id: { in: [first.id, second.id] },
            status: AttachmentStatus.CLEANUP_PENDING,
          },
        }),
      ).toBe(2);
      expect(
        await prisma.attachment.findUniqueOrThrow({ where: { id: recent.id } }),
      ).toEqual(recent);
      expect(
        await prisma.attachment.findUniqueOrThrow({
          where: { id: available.id },
        }),
      ).toEqual(available);
    });
    it('returns zero when no reservations exist', async () => {
      await expect(
        recoveryService().markStaleAttachmentsForCleanup(),
      ).resolves.toBe(0);
    });
    it('starts a fresh cleanup grace period before removing a recovered object', async () => {
      const now = new Date();
      const original = await prisma.attachment.create({
        data: {
          ...data,
          updatedAt: new Date(now.getTime() - ATTACHMENT_CLEANUP_GRACE_MS),
        },
      });
      const remove = jest
        .fn<AttachmentStorageService['remove']>()
        .mockResolvedValue(undefined);
      const service = recoveryService(remove);
      await service.markStaleAttachmentsForCleanup(now);
      const marked = await prisma.attachment.findUniqueOrThrow({
        where: { id: original.id },
      });
      await expect(
        service.cleanupAttachment(
          original.id,
          new Date(
            marked.updatedAt.getTime() + ATTACHMENT_CLEANUP_GRACE_MS - 1,
          ),
        ),
      ).resolves.toBe(false);
      expect(remove).not.toHaveBeenCalled();
      await expect(
        service.cleanupAttachment(
          original.id,
          new Date(marked.updatedAt.getTime() + ATTACHMENT_CLEANUP_GRACE_MS),
        ),
      ).resolves.toBe(true);
      expect(remove).toHaveBeenCalledTimes(1);
    });
    it('cannot both recover and finalise the same Pending reservation', async () => {
      const now = new Date();
      const original = await prisma.attachment.create({
        data: {
          ...data,
          updatedAt: new Date(now.getTime() - ATTACHMENT_CLEANUP_GRACE_MS),
        },
      });
      const service = recoveryService();
      const [finalised, recovered] = await Promise.allSettled([
        service.finalizeAttachment(data.claimId, original.id, {
          staffId: data.uploadedById,
          role: StaffRole.STORE_STAFF,
          storeIds: [storeId],
        }),
        service.markStaleAttachmentsForCleanup(now),
      ]);
      const stored = await prisma.attachment.findUniqueOrThrow({
        where: { id: original.id },
      });
      if (finalised.status === 'fulfilled') {
        expect(recovered).toMatchObject({ status: 'fulfilled', value: 0 });
        expect(stored.status).toBe(AttachmentStatus.AVAILABLE);
      } else {
        expect(finalised.reason).toMatchObject({ status: 409 });
        expect(recovered).toMatchObject({ status: 'fulfilled', value: 1 });
        expect(stored).toMatchObject({
          status: AttachmentStatus.CLEANUP_PENDING,
          availableAt: null,
        });
      }
    });
  });

  describe('Failed-object cleanup with PostgreSQL and mocked Storage', () => {
    const now = new Date('2026-12-08T04:00:00.000Z');
    const cutoff = new Date(now.getTime() - ATTACHMENT_CLEANUP_GRACE_MS);
    const remove = jest.fn<AttachmentStorageService['remove']>();
    let service: AttachmentService;
    beforeEach(() => {
      remove.mockReset().mockResolvedValue(undefined);
      service = new AttachmentService(prisma, data.bucket, {
        remove,
      } as unknown as AttachmentStorageService);
    });

    it.each([
      { offset: -1, eligible: true },
      { offset: 0, eligible: true },
      { offset: 1, eligible: false },
    ])(
      'enforces the inclusive grace boundary at offset $offset ms',
      async ({ offset, eligible }) => {
        const original = await prisma.attachment.create({
          data: {
            ...data,
            status: AttachmentStatus.CLEANUP_PENDING,
            updatedAt: new Date(cutoff.getTime() + offset),
          },
        });
        remove.mockImplementation(async (bucket, objectPath) => {
          expect(bucket).toBe(original.bucket);
          expect(objectPath).toBe(original.objectPath);
          expect(
            await prisma.attachment.findUnique({ where: { id: original.id } }),
          ).toEqual(original);
        });
        await expect(service.cleanupAttachment(original.id, now)).resolves.toBe(
          eligible,
        );
        expect(remove).toHaveBeenCalledTimes(eligible ? 1 : 0);
        expect(
          await prisma.attachment.findUnique({ where: { id: original.id } }),
        ).toEqual(eligible ? null : original);
        if (eligible) {
          await expect(
            service.cleanupAttachment(original.id, now),
          ).resolves.toBe(false);
          expect(remove).toHaveBeenCalledTimes(1);
        }
      },
    );
    it.each([AttachmentStatus.PENDING, AttachmentStatus.AVAILABLE])(
      'does not remove old %s photos',
      async (status) => {
        const original = await prisma.attachment.create({
          data: {
            ...data,
            status,
            availableAt:
              status === AttachmentStatus.AVAILABLE ? availableAt : null,
            updatedAt: cutoff,
          },
        });
        await expect(service.cleanupAttachment(original.id, now)).resolves.toBe(
          false,
        );
        expect(remove).not.toHaveBeenCalled();
        expect(
          await prisma.attachment.findUnique({ where: { id: original.id } }),
        ).toEqual(original);
      },
    );
    it('retains metadata on provider failure and succeeds on a later attempt', async () => {
      const original = await prisma.attachment.create({
        data: {
          ...data,
          status: AttachmentStatus.CLEANUP_PENDING,
          updatedAt: cutoff,
        },
      });
      const failure = new Error('Fictional provider failure');
      remove.mockRejectedValueOnce(failure);
      await expect(service.cleanupAttachment(original.id, now)).rejects.toBe(
        failure,
      );
      expect(
        await prisma.attachment.findUnique({ where: { id: original.id } }),
      ).toEqual(original);
      await expect(service.cleanupAttachment(original.id, now)).resolves.toBe(
        true,
      );
      expect(remove).toHaveBeenCalledTimes(2);
    });
    it('retains the saved reference when deletion fails after object removal, allowing retry', async () => {
      const original = await prisma.attachment.create({
        data: {
          ...data,
          status: AttachmentStatus.CLEANUP_PENDING,
          updatedAt: cutoff,
        },
      });
      const failure = new Error('Fictional metadata deletion failure');
      const failingClient = prisma.$extends({
        query: {
          attachment: {
            deleteMany() {
              throw failure;
            },
          },
        },
      });
      const failing = new AttachmentService(
        failingClient as unknown as PrismaService,
        data.bucket,
        { remove } as unknown as AttachmentStorageService,
      );
      await expect(failing.cleanupAttachment(original.id, now)).rejects.toBe(
        failure,
      );
      expect(
        await prisma.attachment.findUnique({ where: { id: original.id } }),
      ).toEqual(original);
      await expect(service.cleanupAttachment(original.id, now)).resolves.toBe(
        true,
      );
      expect(remove).toHaveBeenCalledTimes(2);
    });
    it('rechecks metadata eligibility after Storage removal', async () => {
      const original = await prisma.attachment.create({
        data: {
          ...data,
          status: AttachmentStatus.CLEANUP_PENDING,
          updatedAt: cutoff,
        },
      });
      remove.mockImplementation(async () => {
        await prisma.attachment.update({
          where: { id: original.id },
          data: { updatedAt: now },
        });
      });
      await expect(service.cleanupAttachment(original.id, now)).resolves.toBe(
        false,
      );
      expect(
        await prisma.attachment.findUniqueOrThrow({
          where: { id: original.id },
        }),
      ).toMatchObject({
        status: AttachmentStatus.CLEANUP_PENDING,
        updatedAt: now,
      });
    });
    it('allows only one metadata deletion when two cleanup workers overlap', async () => {
      const original = await prisma.attachment.create({
        data: {
          ...data,
          status: AttachmentStatus.CLEANUP_PENDING,
          updatedAt: cutoff,
        },
      });
      const results = await Promise.all([
        service.cleanupAttachment(original.id, now),
        service.cleanupAttachment(original.id, now),
      ]);
      expect(results.sort()).toEqual([false, true]);
      expect(
        await prisma.attachment.findUnique({ where: { id: original.id } }),
      ).toBeNull();
      // Provider deletion may run twice; no exactly-once external guarantee is claimed.
    });
  });

  describe('Upload orchestration with PostgreSQL and mocked Storage', () => {
    const bytes = Buffer.from([255, 216, 255, 224, 0, 16, 74, 70, 73, 70, 0]);
    const upload = jest.fn<AttachmentStorageService['upload']>();
    let service: AttachmentService;
    function caller() {
      return {
        staffId: data.uploadedById,
        role: StaffRole.STORE_STAFF,
        storeIds: [storeId],
      };
    }
    beforeEach(() => {
      upload.mockReset().mockResolvedValue(undefined);
      service = new AttachmentService(prisma, data.bucket, {
        upload,
      } as unknown as AttachmentStorageService);
    });

    it('reserves Pending before Storage and returns persisted Available metadata only after success', async () => {
      upload.mockImplementation(async (bucket, objectPath) => {
        const pending = await prisma.attachment.findUniqueOrThrow({
          where: { bucket_objectPath: { bucket, objectPath } },
        });
        expect(pending).toMatchObject({
          claimId: data.claimId,
          uploadedById: data.uploadedById,
          status: AttachmentStatus.PENDING,
          availableAt: null,
          mimeType: 'image/jpeg',
          sizeBytes: bytes.byteLength,
        });
      });
      const result = await service.upload(data.claimId, caller(), bytes);
      expect(result).toMatchObject({
        status: AttachmentStatus.AVAILABLE,
        availableAt: expect.any(Date),
        bucket: data.bucket,
        mimeType: 'image/jpeg',
        sizeBytes: bytes.byteLength,
      });
      expect(
        await prisma.attachment.findUniqueOrThrow({ where: { id: result.id } }),
      ).toEqual(result);
      expect(upload).toHaveBeenCalledTimes(1);
    });

    it('leaves failed Storage uploads marked for cleanup and rethrows the original failure', async () => {
      const failure = new ServiceUnavailableException('Unable to upload photo');
      upload.mockRejectedValue(failure);
      await expect(service.upload(data.claimId, caller(), bytes)).rejects.toBe(
        failure,
      );
      const rows = await prisma.attachment.findMany({
        where: { claimId: data.claimId },
      });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        status: AttachmentStatus.CLEANUP_PENDING,
        availableAt: null,
      });
      expect(upload).toHaveBeenCalledTimes(1);
    });

    it('handles resolution during Storage upload without holding the claim lock across that network phase', async () => {
      upload.mockImplementation(async () => {
        // Simulate a concurrent resolution; this direct write does not test decision policy.
        await prisma.claim.update({
          where: { id: data.claimId },
          data: { status: ClaimStatus.RESOLVED, resolvedAt: new Date() },
        });
      });
      await expect(
        service.upload(data.claimId, caller(), bytes),
      ).rejects.toMatchObject({ status: 409 });
      const rows = await prisma.attachment.findMany({
        where: { claimId: data.claimId },
      });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        status: AttachmentStatus.CLEANUP_PENDING,
        availableAt: null,
      });
    });

    it('marks the reservation for cleanup after finalisation rolls back', async () => {
      const failure = new Error('Fictional final-read failure');
      const failingClient = prisma.$extends({
        query: {
          attachment: {
            findUniqueOrThrow() {
              throw failure;
            },
          },
        },
      });
      const failingService = new AttachmentService(
        failingClient as unknown as PrismaService,
        data.bucket,
        { upload } as unknown as AttachmentStorageService,
      );
      await expect(
        failingService.upload(data.claimId, caller(), bytes),
      ).rejects.toBe(failure);
      expect(
        await prisma.attachment.findFirstOrThrow({
          where: { claimId: data.claimId },
        }),
      ).toMatchObject({
        status: AttachmentStatus.CLEANUP_PENDING,
        availableAt: null,
      });
      expect(upload).toHaveBeenCalledTimes(1);
    });

    it('preserves an Available photo if finalisation committed before its response was lost', async () => {
      const original = service.finalizeAttachment.bind(service);
      const failure = new Error('Fictional lost commit acknowledgement');
      const finalize = jest
        .spyOn(service, 'finalizeAttachment')
        .mockImplementation(async (...args) => {
          await original(...args);
          throw failure;
        });
      try {
        await expect(
          service.upload(data.claimId, caller(), bytes),
        ).rejects.toBe(failure);
        expect(
          await prisma.attachment.findFirstOrThrow({
            where: { claimId: data.claimId },
          }),
        ).toMatchObject({
          status: AttachmentStatus.AVAILABLE,
          availableAt: expect.any(Date),
        });
        expect(upload).toHaveBeenCalledTimes(1);
      } finally {
        finalize.mockRestore();
      }
    });
  });

  describe('Attachment finalisation', () => {
    function service(database: PrismaService = prisma) {
      return new AttachmentService(
        database,
        data.bucket,
        new AttachmentStorageService(null),
      );
    }
    function caller(role: StaffRole = StaffRole.STORE_STAFF) {
      return { staffId: data.uploadedById, role, storeIds: [storeId] };
    }

    it.each([
      StaffRole.ADMIN,
      StaffRole.STORE_STAFF,
      StaffRole.WAREHOUSE_STAFF,
    ])(
      'makes the uploader-owned pending photo available as %s',
      async (role) => {
        if (role === StaffRole.WAREHOUSE_STAFF) {
          await prisma.claim.update({
            where: { id: data.claimId },
            data: { assignedAssessorId: data.uploadedById },
          });
        }
        const pending = await prisma.attachment.create({ data });
        const before = Date.now();
        const result = await service().finalizeAttachment(
          data.claimId,
          pending.id,
          caller(role),
        );
        const after = Date.now();
        expect(result).toMatchObject({
          ...data,
          status: AttachmentStatus.AVAILABLE,
          availableAt: expect.any(Date),
        });
        expect(result.availableAt!.getTime()).toBeGreaterThanOrEqual(before);
        expect(result.availableAt!.getTime()).toBeLessThanOrEqual(after);
        expect(
          await prisma.attachment.findUniqueOrThrow({
            where: { id: pending.id },
          }),
        ).toEqual(result);
        await expect(
          service().finalizeAttachment(data.claimId, pending.id, caller(role)),
        ).rejects.toMatchObject({ status: 409 });
        expect(
          await prisma.attachment.findUniqueOrThrow({
            where: { id: pending.id },
          }),
        ).toEqual(result);
      },
    );

    it.each(['other uploader', 'other claim', 'other store'])(
      'denies finalisation for %s and leaves the reservation pending',
      async (scenario) => {
        const pending = await prisma.attachment.create({ data });
        const staff = caller();
        if (scenario === 'other uploader') staff.staffId = staffIds[0];
        if (scenario === 'other store') staff.storeIds = [];
        await expect(
          service().finalizeAttachment(
            scenario === 'other claim' ? claimIds[1] : data.claimId,
            pending.id,
            staff,
          ),
        ).rejects.toMatchObject({ status: 404 });
        expect(
          await prisma.attachment.findUniqueOrThrow({
            where: { id: pending.id },
          }),
        ).toEqual(pending);
      },
    );

    it('rejects a claim resolved after reservation without making the photo available', async () => {
      const pending = await prisma.attachment.create({ data });
      await prisma.claim.update({
        where: { id: data.claimId },
        data: { status: ClaimStatus.RESOLVED, resolvedAt: new Date() },
      });
      await expect(
        service().finalizeAttachment(data.claimId, pending.id, caller()),
      ).rejects.toMatchObject({ status: 409 });
      expect(
        await prisma.attachment.findUniqueOrThrow({
          where: { id: pending.id },
        }),
      ).toEqual(pending);
    });

    it('rejects a reservation already claimed for cleanup', async () => {
      const pending = await prisma.attachment.create({
        data: { ...data, status: AttachmentStatus.CLEANUP_PENDING },
      });
      await expect(
        service().finalizeAttachment(data.claimId, pending.id, caller()),
      ).rejects.toMatchObject({ status: 409 });
      expect(
        await prisma.attachment.findUniqueOrThrow({
          where: { id: pending.id },
        }),
      ).toEqual(pending);
    });

    it('rolls back the availability update when the final read fails', async () => {
      const pending = await prisma.attachment.create({ data });
      const failure = new Error('Fictional post-update read failure');
      const failingClient = prisma.$extends({
        query: {
          attachment: {
            findUniqueOrThrow() {
              throw failure;
            },
          },
        },
      });
      await expect(
        service(failingClient as unknown as PrismaService).finalizeAttachment(
          data.claimId,
          pending.id,
          caller(),
        ),
      ).rejects.toBe(failure);
      expect(
        await prisma.attachment.findUniqueOrThrow({
          where: { id: pending.id },
        }),
      ).toEqual(pending);
    });

    it('commits only one of two competing finalisations', async () => {
      const pending = await prisma.attachment.create({ data });
      const results = await Promise.allSettled([
        service().finalizeAttachment(data.claimId, pending.id, caller()),
        service().finalizeAttachment(data.claimId, pending.id, caller()),
      ]);
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      expect(
        results.find((result) => result.status === 'rejected'),
      ).toMatchObject({ status: 'rejected', reason: { status: 409 } });
      expect(
        await prisma.attachment.findUniqueOrThrow({
          where: { id: pending.id },
        }),
      ).toMatchObject({
        status: AttachmentStatus.AVAILABLE,
        availableAt: expect.any(Date),
      });
    });

    it('does not overwrite a competing cleanup claim', async () => {
      const pending = await prisma.attachment.create({ data });
      const [finalised, cleanup] = await Promise.allSettled([
        service().finalizeAttachment(data.claimId, pending.id, caller()),
        service().markAttachForCleanup(pending.id),
      ]);
      const stored = await prisma.attachment.findUniqueOrThrow({
        where: { id: pending.id },
      });
      if (finalised.status === 'fulfilled') {
        expect(cleanup).toMatchObject({
          status: 'fulfilled',
          value: false,
        });
        expect(stored.status).toBe(AttachmentStatus.AVAILABLE);
      } else {
        expect(finalised.reason).toMatchObject({ status: 409 });
        expect(cleanup).toMatchObject({
          status: 'fulfilled',
          value: true,
        });
        expect(stored).toMatchObject({
          status: AttachmentStatus.CLEANUP_PENDING,
          availableAt: null,
        });
      }
    });
  });

  describe('Internal cleanup marking', () => {
    it.each([
      AttachmentStatus.PENDING,
      AttachmentStatus.CLEANUP_PENDING,
      AttachmentStatus.AVAILABLE,
    ])('safely handles %s and repeated cleanup marking', async (status) => {
      const original = await prisma.attachment.create({
        data: {
          ...data,
          status,
          availableAt:
            status === AttachmentStatus.AVAILABLE ? availableAt : null,
        },
      });
      const service = new AttachmentService(
        prisma,
        data.bucket,
        new AttachmentStorageService(null),
      );
      await expect(service.markAttachForCleanup(original.id)).resolves.toBe(
        status === AttachmentStatus.PENDING,
      );
      const stored = await prisma.attachment.findUniqueOrThrow({
        where: { id: original.id },
      });
      if (status === AttachmentStatus.PENDING) {
        expect(stored).toMatchObject({
          ...data,
          id: original.id,
          status: AttachmentStatus.CLEANUP_PENDING,
          availableAt: null,
        });
      } else {
        expect(stored).toEqual(original);
      }
      await expect(service.markAttachForCleanup(original.id)).resolves.toBe(
        false,
      );
      expect(
        await prisma.attachment.findUniqueOrThrow({
          where: { id: original.id },
        }),
      ).toEqual(stored);
    });
    it('returns false for missing metadata without creating a record', async () => {
      const service = new AttachmentService(
        prisma,
        data.bucket,
        new AttachmentStorageService(null),
      );
      await expect(service.markAttachForCleanup(randomUUID())).resolves.toBe(
        false,
      );
      expect(
        await prisma.attachment.count({ where: { claimId: data.claimId } }),
      ).toBe(0);
    });
  });

  it('holds the claim lock until transaction end and blocks concurrent resolution', async () => {
    const service = new AttachmentService(
      prisma,
      data.bucket,
      new AttachmentStorageService(null),
    );
    const staff = {
      staffId: staffIds[0],
      role: StaffRole.STORE_STAFF,
      storeIds: [storeId],
    };
    let signalReady!: () => void;
    let release!: () => void;
    const ready = new Promise<void>((resolve) => {
      signalReady = resolve;
    });
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const locking = prisma.$transaction(
      async (tx) => {
        const claim = await service.lockClaimForUpload(data.claimId, staff, tx);
        signalReady();
        await hold;
        return claim;
      },
      { timeout: 10000 },
    );
    try {
      await Promise.race([ready, locking]);
      await expect(
        prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SET LOCAL lock_timeout = '100ms'`;
          return tx.claim.update({
            where: { id: data.claimId },
            data: { status: ClaimStatus.RESOLVED, resolvedAt: new Date() },
          });
        }),
      ).rejects.toThrow(/lock timeout/);
      expect(
        await prisma.claim.findUniqueOrThrow({ where: { id: data.claimId } }),
      ).toMatchObject({ status: ClaimStatus.SUBMITTED, resolvedAt: null });
    } finally {
      release();
      await locking;
    }
    await expect(
      prisma.claim.update({
        where: { id: data.claimId },
        data: { status: ClaimStatus.RESOLVED, resolvedAt: new Date() },
      }),
    ).resolves.toMatchObject({ status: ClaimStatus.RESOLVED });
  });

  it('denies an out-of-scope claim through a real transaction', async () => {
    const service = new AttachmentService(
      prisma,
      data.bucket,
      new AttachmentStorageService(null),
    );
    await expect(
      prisma.$transaction((tx) =>
        service.lockClaimForUpload(
          data.claimId,
          { staffId: staffIds[0], role: StaffRole.STORE_STAFF, storeIds: [] },
          tx,
        ),
      ),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('defaults to Pending with no availability time and preserves metadata and relationships', async () => {
    const created = await prisma.attachment.create({ data });
    expect(created).toMatchObject({
      ...data,
      status: AttachmentStatus.PENDING,
      availableAt: null,
      id: expect.any(String),
      createdAt: expect.any(Date),
      updatedAt: expect.any(Date),
    });
    expect(
      await prisma.attachment.findUnique({ where: { id: created.id } }),
    ).toEqual(created);
    expect(
      (
        await prisma.claim.findUniqueOrThrow({
          where: { id: claimIds[0] },
          include: { attachments: true },
        })
      ).attachments,
    ).toEqual([created]);
    expect(
      (
        await prisma.staffProfile.findUniqueOrThrow({
          where: { id: staffIds[1] },
          include: { attachments: true },
        })
      ).attachments,
    ).toEqual([created]);
  });

  it.each([1, 5242880])('accepts size boundary %s', async (sizeBytes) => {
    expect(
      (await prisma.attachment.create({ data: { ...data, sizeBytes } }))
        .sizeBytes,
    ).toBe(sizeBytes);
  });
  it.each([0, -1, 5242881])(
    'rejects size %s on insert and update',
    async (sizeBytes) => {
      await expect(
        prisma.attachment.create({ data: { ...data, sizeBytes } }),
      ).rejects.toThrow(/Attachment_sizeBytes_check/);
      expect(
        await prisma.attachment.count({ where: { claimId: data.claimId } }),
      ).toBe(0);
      const original = await prisma.attachment.create({ data });
      await expect(
        prisma.attachment.update({
          where: { id: original.id },
          data: { sizeBytes },
        }),
      ).rejects.toThrow(/Attachment_sizeBytes_check/);
      expect(
        await prisma.attachment.findUnique({ where: { id: original.id } }),
      ).toEqual(original);
    },
  );

  it.each(['image/jpeg', 'image/png', 'image/webp'])(
    'accepts supported MIME type %s',
    async (mimeType) => {
      expect(
        (await prisma.attachment.create({ data: { ...data, mimeType } }))
          .mimeType,
      ).toBe(mimeType);
    },
  );
  it.each([
    'image/gif',
    'image/svg+xml',
    'application/pdf',
    'image/jpg',
    'IMAGE/PNG',
    '',
  ])('rejects MIME type %s on insert and update', async (mimeType) => {
    await expect(
      prisma.attachment.create({ data: { ...data, mimeType } }),
    ).rejects.toThrow(/Attachment_mimeType_check/);
    const original = await prisma.attachment.create({ data });
    await expect(
      prisma.attachment.update({
        where: { id: original.id },
        data: { mimeType },
      }),
    ).rejects.toThrow(/Attachment_mimeType_check/);
    expect(
      await prisma.attachment.findUnique({ where: { id: original.id } }),
    ).toEqual(original);
  });

  it.each([
    { status: AttachmentStatus.PENDING, availableAt: null },
    { status: AttachmentStatus.CLEANUP_PENDING, availableAt: null },
    { status: AttachmentStatus.AVAILABLE, availableAt },
  ])('accepts consistent lifecycle $status', async (lifecycle) => {
    const created = await prisma.attachment.create({
      data: { ...data, ...lifecycle },
    });
    expect(created).toMatchObject(lifecycle);
  });
  it.each([
    { status: AttachmentStatus.PENDING, availableAt },
    { status: AttachmentStatus.CLEANUP_PENDING, availableAt },
    { status: AttachmentStatus.AVAILABLE, availableAt: null },
  ])(
    'rejects inconsistent lifecycle $status on insert and update',
    async (lifecycle) => {
      await expect(
        prisma.attachment.create({ data: { ...data, ...lifecycle } }),
      ).rejects.toThrow(/Attachment_availableAt_check/);
      const original = await prisma.attachment.create({ data });
      await expect(
        prisma.attachment.update({
          where: { id: original.id },
          data: lifecycle,
        }),
      ).rejects.toThrow(/Attachment_availableAt_check/);
      expect(
        await prisma.attachment.findUnique({ where: { id: original.id } }),
      ).toEqual(original);
    },
  );
  it('finalises availability with the status and timestamp changed together', async () => {
    const pending = await prisma.attachment.create({ data });
    await expect(
      prisma.attachment.update({
        where: { id: pending.id },
        data: { status: AttachmentStatus.AVAILABLE },
      }),
    ).rejects.toThrow(/Attachment_availableAt_check/);
    const available = await prisma.attachment.update({
      where: { id: pending.id },
      data: { status: AttachmentStatus.AVAILABLE, availableAt },
    });
    expect(available).toMatchObject({
      status: AttachmentStatus.AVAILABLE,
      availableAt,
    });
    expect(available.createdAt).toEqual(pending.createdAt);
  });

  for (const field of ['bucket', 'objectPath'] as const) {
    it.each(['', '   '])(
      `rejects blank ${field} %j on insert and update`,
      async (value) => {
        await expect(
          prisma.attachment.create({ data: { ...data, [field]: value } }),
        ).rejects.toThrow(/Attachment_storageReference_check/);
        const original = await prisma.attachment.create({ data });
        await expect(
          prisma.attachment.update({
            where: { id: original.id },
            data: { [field]: value },
          }),
        ).rejects.toThrow(/Attachment_storageReference_check/);
        expect(
          await prisma.attachment.findUnique({ where: { id: original.id } }),
        ).toEqual(original);
      },
    );
  }

  it('rejects duplicate bucket/object paths across claims on insert and update', async () => {
    const original = await prisma.attachment.create({ data });
    await expect(
      prisma.attachment.create({ data: { ...data, claimId: claimIds[1] } }),
    ).rejects.toMatchObject({ code: 'P2002' });
    const other = await prisma.attachment.create({
      data: {
        ...data,
        claimId: claimIds[1],
        objectPath: `${data.objectPath}-other`,
      },
    });
    await expect(
      prisma.attachment.update({
        where: { id: other.id },
        data: { objectPath: data.objectPath },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    expect(
      await prisma.attachment.findUnique({ where: { id: original.id } }),
    ).toEqual(original);
    expect(
      await prisma.attachment.findUnique({ where: { id: other.id } }),
    ).toEqual(other);
  });
  it('allows the same object path in another bucket', async () => {
    await prisma.attachment.create({ data });
    await expect(
      prisma.attachment.create({
        data: { ...data, bucket: 'another-fictional-bucket' },
      }),
    ).resolves.toMatchObject({ objectPath: data.objectPath });
  });
  it('allows multiple distinct photos for one claim', async () => {
    await prisma.attachment.create({ data });
    await prisma.attachment.create({
      data: { ...data, objectPath: `${data.objectPath}-another` },
    });
    expect(
      await prisma.attachment.count({ where: { claimId: data.claimId } }),
    ).toBe(2);
  });

  it.each(['claimId', 'uploadedById'] as const)(
    'rejects nonexistent %s on insert and update',
    async (field) => {
      const invalid = { [field]: randomUUID() };
      await expect(
        prisma.attachment.create({ data: { ...data, ...invalid } }),
      ).rejects.toMatchObject({ code: 'P2003' });
      const original = await prisma.attachment.create({ data });
      await expect(
        prisma.attachment.update({ where: { id: original.id }, data: invalid }),
      ).rejects.toMatchObject({ code: 'P2003' });
      expect(
        await prisma.attachment.findUnique({ where: { id: original.id } }),
      ).toEqual(original);
    },
  );
  it.each(['claim', 'uploader'])(
    'restricts deletion of a referenced %s',
    async (parent) => {
      const created = await prisma.attachment.create({ data });
      const deletion =
        parent === 'claim'
          ? prisma.claim.delete({ where: { id: data.claimId } })
          : prisma.staffProfile.delete({ where: { id: data.uploadedById } });
      await expect(deletion).rejects.toMatchObject({ code: 'P2003' });
      expect(
        await prisma.attachment.findUnique({ where: { id: created.id } }),
      ).toEqual(created);
    },
  );
});
