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
import type { SupabaseClient } from '@supabase/supabase-js';
import { AttachmentStorageService } from '../src/attachments/attachment-storage.service.js';
import { STORAGE_CLIENT } from '../src/attachments/storage-client.provider.js';
import type { AttachmentMimeType } from '../src/attachments/attachment-policy.js';

describe('Attachment Storage upload adapter', () => {
  const bucket = 'fictional-photos';
  const path = 'claims/fictional-claim/fictional-photo.png';
  const bytes = new Uint8Array([1, 2, 3]);
  const upload =
    jest.fn<
      (
        path: string,
        bytes: Uint8Array,
        options: { contentType: string; upsert: boolean },
      ) => Promise<{ error: { message: string } | null }>
    >();
  const from = jest.fn<(bucket: string) => { upload: typeof upload }>();
  const client = { storage: { from } } as unknown as SupabaseClient;
  let module: TestingModule | undefined;
  let service: AttachmentStorageService;

  beforeEach(async () => {
    module = undefined;
    upload.mockReset().mockResolvedValue({ error: null });
    from.mockReset().mockReturnValue({ upload });
    module = await Test.createTestingModule({
      providers: [
        AttachmentStorageService,
        { provide: STORAGE_CLIENT, useValue: client },
      ],
    }).compile();
    service = module.get(AttachmentStorageService);
  });
  afterEach(async () => {
    await module?.close();
  });

  it.each<AttachmentMimeType>(['image/jpeg', 'image/png', 'image/webp'])(
    'uploads validated %s bytes with their content type and without overwriting',
    async (mimeType) => {
      await expect(
        service.upload(bucket, path, bytes, mimeType),
      ).resolves.toBeUndefined();
      expect(from).toHaveBeenCalledTimes(1);
      expect(from).toHaveBeenCalledWith(bucket);
      expect(upload).toHaveBeenCalledTimes(1);
      expect(upload).toHaveBeenCalledWith(path, bytes, {
        contentType: mimeType,
        upsert: false,
      });
    },
  );

  it('returns 503 before calling Storage when no client is configured', async () => {
    const unconfigured = await Test.createTestingModule({
      providers: [
        AttachmentStorageService,
        { provide: STORAGE_CLIENT, useValue: null },
      ],
    }).compile();
    try {
      await expect(
        unconfigured
          .get(AttachmentStorageService)
          .upload(bucket, path, bytes, 'image/png'),
      ).rejects.toMatchObject({
        status: 503,
        message: 'Photo storage is not configured',
      });
      expect(from).not.toHaveBeenCalled();
      expect(upload).not.toHaveBeenCalled();
    } finally {
      await unconfigured.close();
    }
  });

  it.each(['Duplicate', 'Access denied', 'Storage unavailable'])(
    'maps a returned %s provider error to generic 503 without retrying',
    async (failure) => {
      upload.mockResolvedValue({
        error: { message: `${failure}: fictional private provider details` },
      });
      await expect(
        service.upload(bucket, path, bytes, 'image/png'),
      ).rejects.toMatchObject({
        status: 503,
        response: {
          statusCode: 503,
          message: 'Unable to upload photo',
          error: 'Service Unavailable',
        },
      });
      expect(upload).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    {
      name: 'network error',
      failure: new TypeError('Fictional private network details'),
    },
    { name: 'unexpected rejection', failure: 'Fictional private failure' },
  ])('maps a $name to generic 503 without retrying', async ({ failure }) => {
    upload.mockRejectedValue(failure);
    await expect(
      service.upload(bucket, path, bytes, 'image/png'),
    ).rejects.toMatchObject({ status: 503, message: 'Unable to upload photo' });
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('maps synchronous SDK failures to generic 503', async () => {
    from.mockImplementation(() => {
      throw new Error('Fictional private SDK details');
    });
    await expect(
      service.upload(bucket, path, bytes, 'image/png'),
    ).rejects.toMatchObject({ status: 503, message: 'Unable to upload photo' });
    expect(from).toHaveBeenCalledTimes(1);
    expect(upload).not.toHaveBeenCalled();
  });

  it('awaits confirmation before reporting success', async () => {
    let release!: (result: { error: null }) => void;
    upload.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    let confirmed = false;
    const pending = service
      .upload(bucket, path, bytes, 'image/png')
      .then(() => {
        confirmed = true;
      });
    await Promise.resolve();
    expect(confirmed).toBe(false);
    release({ error: null });
    await pending;
    expect(confirmed).toBe(true);
  });
});
