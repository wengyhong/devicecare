import 'reflect-metadata';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { Logger } from '@nestjs/common';
import { AttachmentService } from '../src/attachments/attachment.service.js';
import { AttachmentStorageService } from '../src/attachments/attachment-storage.service.js';
import type { PrismaService } from '../src/database/prisma.service.js';

describe('Attachment cleanup batch runner', () => {
  const now = new Date('2026-12-08T04:00:00.000Z');
  let service: AttachmentService;
  let mark: jest.SpiedFunction<
    AttachmentService['markStaleAttachmentsForCleanup']
  >;
  let find: jest.SpiedFunction<AttachmentService['findAttachmentsForCleanup']>;
  let cleanup: jest.SpiedFunction<AttachmentService['cleanupAttachment']>;
  let warn: jest.SpiedFunction<Logger['warn']>;
  beforeEach(() => {
    service = new AttachmentService(
      {} as PrismaService,
      'fictional-photos',
      new AttachmentStorageService(null),
    );
    mark = jest
      .spyOn(service, 'markStaleAttachmentsForCleanup')
      .mockResolvedValue(2);
    find = jest
      .spyOn(service, 'findAttachmentsForCleanup')
      .mockResolvedValue([]);
    cleanup = jest.spyOn(service, 'cleanupAttachment').mockResolvedValue(true);
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('reports recovered reservations even when no objects are old enough to remove', async () => {
    await expect(service.runCleanupBatch(now)).resolves.toEqual({
      marked: 2,
      cleaned: 0,
      skipped: 0,
      failed: 0,
    });
    expect(mark).toHaveBeenCalledWith(now);
    expect(find).toHaveBeenCalledWith(now);
    expect(mark.mock.invocationCallOrder[0]).toBeLessThan(
      find.mock.invocationCallOrder[0]!,
    );
    expect(cleanup).not.toHaveBeenCalled();
  });
  it('counts mixed outcomes, logs only failed IDs, and continues after a failed object', async () => {
    find.mockResolvedValue([
      { id: 'fictional-failed' },
      { id: 'fictional-cleaned' },
      { id: 'fictional-skipped' },
    ]);
    cleanup
      .mockRejectedValueOnce(new Error('Fictional private provider details'))
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    await expect(service.runCleanupBatch(now)).resolves.toEqual({
      marked: 2,
      cleaned: 1,
      skipped: 1,
      failed: 1,
    });
    expect(cleanup.mock.calls).toEqual([
      ['fictional-failed', now],
      ['fictional-cleaned', now],
      ['fictional-skipped', now],
    ]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      'Unable to clean attachment fictional-failed',
    );
  });
  it('processes objects sequentially rather than starting the whole batch concurrently', async () => {
    find.mockResolvedValue([{ id: 'first' }, { id: 'second' }]);
    let signalStarted!: () => void;
    let release!: () => void;
    const started = new Promise<void>((resolve) => {
      signalStarted = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    cleanup.mockImplementation(async (id) => {
      if (id === 'first') {
        signalStarted();
        await gate;
      }
      return true;
    });
    const pending = service.runCleanupBatch(now);
    await started;
    expect(cleanup).toHaveBeenCalledTimes(1);
    release();
    await expect(pending).resolves.toEqual({
      marked: 2,
      cleaned: 2,
      skipped: 0,
      failed: 0,
    });
  });
  it('propagates recovery failure before querying or processing a batch', async () => {
    const failure = new Error('Fictional recovery failure');
    mark.mockRejectedValue(failure);
    await expect(service.runCleanupBatch(now)).rejects.toBe(failure);
    expect(find).not.toHaveBeenCalled();
    expect(cleanup).not.toHaveBeenCalled();
  });
  it('propagates batch-selection failure instead of reporting empty success', async () => {
    const failure = new Error('Fictional selection failure');
    find.mockRejectedValue(failure);
    await expect(service.runCleanupBatch(now)).rejects.toBe(failure);
    expect(cleanup).not.toHaveBeenCalled();
  });
  it('uses one current-time snapshot for all batch operations', async () => {
    jest.useFakeTimers({ now });
    find.mockResolvedValue([{ id: 'fictional-photo' }]);
    await service.runCleanupBatch();
    expect(mark).toHaveBeenCalledWith(now);
    expect(find).toHaveBeenCalledWith(now);
    expect(cleanup).toHaveBeenCalledWith('fictional-photo', now);
  });
});
