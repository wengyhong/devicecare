import 'reflect-metadata';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { AttachmentService } from '../src/attachments/attachment.service.js';
import type { AttachmentStorageService } from '../src/attachments/attachment-storage.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import { AttachmentStatus } from '../src/generated/prisma/enums.js';
import { ATTACHMENT_CLEANUP_GRACE_MS } from '../src/attachments/attachment-policy.js';

describe('Failed attachment cleanup', () => {
  const metadata = {
    id: '11111111-1111-4111-8111-111111111111',
    bucket: 'fictional-original-bucket',
    objectPath: 'claims/fictional/photo.png',
  };
  const now = new Date('2026-12-08T04:00:00.000Z');
  const cutoff = new Date(now.getTime() - ATTACHMENT_CLEANUP_GRACE_MS);
  const findUnique =
    jest.fn<(query: unknown) => Promise<typeof metadata | null>>();
  const deleteMany = jest.fn<(query: unknown) => Promise<{ count: number }>>();
  const remove = jest.fn<AttachmentStorageService['remove']>();
  const service = new AttachmentService(
    { attachment: { findUnique, deleteMany } } as unknown as PrismaService,
    'different-current-bucket',
    { remove } as unknown as AttachmentStorageService,
  );
  beforeEach(() => {
    findUnique.mockReset().mockResolvedValue(metadata);
    deleteMany.mockReset().mockResolvedValue({ count: 1 });
    remove.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('removes the saved object before deleting eligible metadata and repeats the safety filters', async () => {
    await expect(service.cleanupAttachment(metadata.id, now)).resolves.toBe(
      true,
    );
    expect(findUnique).toHaveBeenCalledWith({
      where: {
        id: metadata.id,
        status: AttachmentStatus.CLEANUP_PENDING,
        availableAt: null,
        updatedAt: { lte: cutoff },
      },
      select: { id: true, bucket: true, objectPath: true },
    });
    expect(remove).toHaveBeenCalledWith(metadata.bucket, metadata.objectPath);
    expect(deleteMany).toHaveBeenCalledWith({
      where: {
        ...metadata,
        status: AttachmentStatus.CLEANUP_PENDING,
        availableAt: null,
        updatedAt: { lte: cutoff },
      },
    });
    expect(remove.mock.invocationCallOrder[0]).toBeLessThan(
      deleteMany.mock.invocationCallOrder[0]!,
    );
    expect(remove).toHaveBeenCalledTimes(1);
  });
  it('does nothing for missing, recent, or ineligible metadata', async () => {
    findUnique.mockResolvedValue(null);
    await expect(service.cleanupAttachment(metadata.id, now)).resolves.toBe(
      false,
    );
    expect(remove).not.toHaveBeenCalled();
    expect(deleteMany).not.toHaveBeenCalled();
  });
  it('defaults its cutoff to the current time minus the grace period', async () => {
    jest.useFakeTimers({ now });
    findUnique.mockResolvedValue(null);
    await service.cleanupAttachment(metadata.id);
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ updatedAt: { lte: cutoff } }),
      }),
    );
  });
  it('preserves metadata when Storage removal fails', async () => {
    const failure = new Error('Fictional removal failure');
    remove.mockRejectedValue(failure);
    await expect(service.cleanupAttachment(metadata.id, now)).rejects.toBe(
      failure,
    );
    expect(deleteMany).not.toHaveBeenCalled();
  });
  it('propagates metadata deletion failure after confirmed removal', async () => {
    const failure = new Error('Fictional metadata failure');
    deleteMany.mockRejectedValue(failure);
    await expect(service.cleanupAttachment(metadata.id, now)).rejects.toBe(
      failure,
    );
    expect(remove).toHaveBeenCalledTimes(1);
    expect(deleteMany).toHaveBeenCalledTimes(1);
  });
  it('does not contact Storage after a lookup failure', async () => {
    const failure = new Error('Fictional lookup failure');
    findUnique.mockRejectedValue(failure);
    await expect(service.cleanupAttachment(metadata.id, now)).rejects.toBe(
      failure,
    );
    expect(remove).not.toHaveBeenCalled();
    expect(deleteMany).not.toHaveBeenCalled();
  });
  it('returns false if the final eligibility check changes no record', async () => {
    deleteMany.mockResolvedValue({ count: 0 });
    await expect(service.cleanupAttachment(metadata.id, now)).resolves.toBe(
      false,
    );
  });
  it('waits for object-removal confirmation before deleting metadata', async () => {
    let release!: () => void;
    remove.mockReturnValue(
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    const pending = service.cleanupAttachment(metadata.id, now);
    await Promise.resolve();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(deleteMany).not.toHaveBeenCalled();
    release();
    await expect(pending).resolves.toBe(true);
  });
});
