import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AttachmentService } from '../src/attachments/attachment.service.js';
import { AttachmentStorageService } from '../src/attachments/attachment-storage.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';
import { AttachmentStatus } from '../src/generated/prisma/enums.js';

describe('Mark an attachment for cleanup', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const updateMany = jest.fn<(query: unknown) => Promise<{ count: number }>>();
  const service = new AttachmentService(
    { attachment: { updateMany } } as unknown as PrismaService,
    'fictional-photos',
    new AttachmentStorageService(null),
  );
  beforeEach(() => {
    updateMany.mockReset().mockResolvedValue({ count: 1 });
  });

  it('claims only a pending attachment with no availability timestamp', async () => {
    await expect(service.markAttachForCleanup(id)).resolves.toBe(true);
    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany).toHaveBeenCalledWith({
      where: { id, status: AttachmentStatus.PENDING, availableAt: null },
      data: { status: AttachmentStatus.CLEANUP_PENDING },
    });
  });
  it('returns false if no pending record changed', async () => {
    updateMany.mockResolvedValue({ count: 0 });
    await expect(service.markAttachForCleanup(id)).resolves.toBe(false);
  });
  it('propagates database failures instead of reporting successful cleanup marking', async () => {
    const failure = new Error('Fictional cleanup-marking failure');
    updateMany.mockRejectedValue(failure);
    await expect(service.markAttachForCleanup(id)).rejects.toBe(failure);
    expect(updateMany).toHaveBeenCalledTimes(1);
  });
});
