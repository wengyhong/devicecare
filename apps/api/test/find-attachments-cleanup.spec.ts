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
import {
  ATTACHMENT_CLEANUP_BATCH_SIZE,
  ATTACHMENT_CLEANUP_GRACE_MS,
} from '../src/attachments/attachment-policy.js';

describe('Attachment cleanup batch selection', () => {
  const now = new Date('2026-12-08T04:00:00.000Z');
  const cutoff = new Date(now.getTime() - ATTACHMENT_CLEANUP_GRACE_MS);
  const findMany = jest.fn<(query: unknown) => Promise<{ id: string }[]>>();
  const service = new AttachmentService(
    { attachment: { findMany } } as unknown as PrismaService,
    'fictional-photos',
    new AttachmentStorageService(null),
  );
  beforeEach(() => {
    findMany.mockReset().mockResolvedValue([]);
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns IDs and requests a bounded, deterministic oldest-first batch', async () => {
    const rows = [{ id: '11111111-1111-4111-8111-111111111111' }];
    findMany.mockResolvedValue(rows);
    await expect(service.findAttachmentsForCleanup(now)).resolves.toBe(rows);
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany).toHaveBeenCalledWith({
      where: {
        status: AttachmentStatus.CLEANUP_PENDING,
        availableAt: null,
        updatedAt: { lte: cutoff },
      },
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
      take: ATTACHMENT_CLEANUP_BATCH_SIZE,
      select: { id: true },
    });
  });
  it('returns an empty list when no rows are eligible', async () => {
    await expect(service.findAttachmentsForCleanup(now)).resolves.toEqual([]);
  });
  it('uses the current time when no clock is supplied', async () => {
    jest.useFakeTimers({ now });
    await service.findAttachmentsForCleanup();
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ updatedAt: { lte: cutoff } }),
      }),
    );
  });
  it('propagates database failures instead of presenting an empty queue', async () => {
    const failure = new Error('Fictional batch query failure');
    findMany.mockRejectedValue(failure);
    await expect(service.findAttachmentsForCleanup(now)).rejects.toBe(failure);
  });
});
