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
import { AttachmentStorageService } from '../src/attachments/attachment-storage.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import { AttachmentStatus } from '../src/generated/prisma/enums.js';
import { ATTACHMENT_CLEANUP_GRACE_MS } from '../src/attachments/attachment-policy.js';

describe('Stale attachment recovery', () => {
  const now = new Date('2026-12-08T04:00:00.000Z');
  const cutoff = new Date(now.getTime() - ATTACHMENT_CLEANUP_GRACE_MS);
  const updateMany = jest.fn<(query: unknown) => Promise<{ count: number }>>();
  const service = new AttachmentService(
    { attachment: { updateMany } } as unknown as PrismaService,
    'fictional-photos',
    new AttachmentStorageService(null),
  );
  beforeEach(() => {
    updateMany.mockReset().mockResolvedValue({ count: 1 });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it.each([0, 3])(
    'returns the actual affected count %s using only stale Pending metadata',
    async (count) => {
      updateMany.mockResolvedValue({ count });
      await expect(service.markStaleAttachmentsForCleanup(now)).resolves.toBe(
        count,
      );
      expect(updateMany).toHaveBeenCalledTimes(1);
      expect(updateMany).toHaveBeenCalledWith({
        where: {
          status: AttachmentStatus.PENDING,
          availableAt: null,
          updatedAt: { lte: cutoff },
        },
        data: { status: AttachmentStatus.CLEANUP_PENDING },
      });
    },
  );
  it('uses the current time when no clock value is supplied', async () => {
    jest.useFakeTimers({ now });
    await service.markStaleAttachmentsForCleanup();
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ updatedAt: { lte: cutoff } }),
      }),
    );
  });
  it('propagates database failures instead of reporting successful recovery', async () => {
    const failure = new Error('Fictional recovery failure');
    updateMany.mockRejectedValue(failure);
    await expect(service.markStaleAttachmentsForCleanup(now)).rejects.toBe(
      failure,
    );
    expect(updateMany).toHaveBeenCalledTimes(1);
  });
});
