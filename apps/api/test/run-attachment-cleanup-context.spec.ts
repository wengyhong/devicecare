import 'reflect-metadata';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module.js';
import { AttachmentService } from '../src/attachments/attachment.service.js';
import { readEnvironment } from '../src/config.js';
import { runAttachmentCleanup } from '../src/attachments/run-attachment-cleanup.js';

describe('Standalone attachment cleanup context', () => {
  const environment = readEnvironment({
    NODE_ENV: 'development',
    DATABASE_URL: 'postgresql://127.0.0.1:55432/devicecare_dev?schema=public',
    SUPABASE_URL: 'https://exampleproject.supabase.co',
    SUPABASE_STORAGE_SECRET_KEY: ['sb', 'secret', 'fictional-test-only'].join(
      '_',
    ),
    SUPABASE_STORAGE_BUCKET: 'fictional-custom-photos',
    RETURN_WINDOW_DAYS: '30',
  });
  const counts = { marked: 2, cleaned: 3, skipped: 1, failed: 0 };
  const batch = jest.fn<AttachmentService['runCleanupBatch']>();
  const get =
    jest.fn<(provider: typeof AttachmentService) => AttachmentService>();
  const close = jest.fn<() => Promise<void>>();
  const context = { get, close } as unknown as INestApplicationContext;
  let create: jest.SpiedFunction<typeof NestFactory.createApplicationContext>;
  let register: jest.SpiedFunction<typeof AppModule.register>;
  beforeEach(() => {
    batch.mockReset().mockResolvedValue(counts);
    get.mockReset().mockReturnValue({
      runCleanupBatch: batch,
    } as unknown as AttachmentService);
    close.mockReset().mockResolvedValue(undefined);
    create = jest
      .spyOn(NestFactory, 'createApplicationContext')
      .mockResolvedValue(context);
    register = jest.spyOn(AppModule, 'register');
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('forwards validated settings, runs one batch, returns its counts, and closes the context', async () => {
    await expect(runAttachmentCleanup(environment)).resolves.toBe(counts);
    expect(register).toHaveBeenCalledWith(
      'postgresql://127.0.0.1:55432/devicecare_dev?schema=public',
      'https://exampleproject.supabase.co',
      30,
      environment.SUPABASE_STORAGE_SECRET_KEY,
      'fictional-custom-photos',
    );
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ module: AppModule }),
      { logger: ['warn', 'error'], abortOnError: false },
    );
    expect(get).toHaveBeenCalledWith(AttachmentService);
    expect(batch).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
  });
  it('rejects unsafe configuration before constructing any context', async () => {
    await expect(
      runAttachmentCleanup({ ...environment, NODE_ENV: 'production' }),
    ).rejects.toThrow(
      'Attachment cleanup requires configured local development services',
    );
    expect(register).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(batch).not.toHaveBeenCalled();
  });
  it('propagates startup failure without attempting to use an unavailable context', async () => {
    const failure = new Error('Fictional context startup failure');
    create.mockRejectedValue(failure);
    await expect(runAttachmentCleanup(environment)).rejects.toBe(failure);
    expect(batch).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });
  it('closes the context when the batch rejects and preserves that failure', async () => {
    const failure = new Error('Fictional batch failure');
    batch.mockRejectedValue(failure);
    await expect(runAttachmentCleanup(environment)).rejects.toBe(failure);
    expect(close).toHaveBeenCalledTimes(1);
  });
  it('does not close dependencies until the batch has settled', async () => {
    let signalStarted!: () => void;
    let release!: () => void;
    const started = new Promise<void>((resolve) => {
      signalStarted = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    batch.mockImplementation(async () => {
      signalStarted();
      await gate;
      return counts;
    });
    const pending = runAttachmentCleanup(environment);
    await started;
    expect(close).not.toHaveBeenCalled();
    release();
    await expect(pending).resolves.toBe(counts);
    expect(close).toHaveBeenCalledTimes(1);
  });
  it('closes the context if service resolution fails', async () => {
    const failure = new Error('Fictional missing service');
    get.mockImplementation(() => {
      throw failure;
    });
    await expect(runAttachmentCleanup(environment)).rejects.toBe(failure);
    expect(close).toHaveBeenCalledTimes(1);
  });
  it('propagates shutdown failure rather than reporting a completely successful command', async () => {
    const failure = new Error('Fictional shutdown failure');
    close.mockRejectedValue(failure);
    await expect(runAttachmentCleanup(environment)).rejects.toBe(failure);
  });
});
