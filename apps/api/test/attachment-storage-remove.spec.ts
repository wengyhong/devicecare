import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AttachmentStorageService } from '../src/attachments/attachment-storage.service.js';

describe('Attachment Storage removal adapter', () => {
  const bucket = 'fictional-photos';
  const path = 'claims/fictional-claim/fictional-photo.png';
  type RemovalResult = {
    data: unknown[] | null;
    error: { message: string } | null;
  };
  const remove = jest.fn<(paths: string[]) => Promise<RemovalResult>>();
  const from = jest.fn<(bucket: string) => { remove: typeof remove }>();
  const client = { storage: { from } } as unknown as SupabaseClient;
  const service = new AttachmentStorageService(client);
  beforeEach(() => {
    remove
      .mockReset()
      .mockResolvedValue({ data: [{ name: path }], error: null });
    from.mockReset().mockReturnValue({ remove });
  });

  it('removes exactly the supplied object in the supplied bucket', async () => {
    await expect(service.remove(bucket, path)).resolves.toBeUndefined();
    expect(from).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith(bucket);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith([path]);
  });
  it('accepts a successful empty provider result', async () => {
    remove.mockResolvedValue({ data: [], error: null });
    await expect(service.remove(bucket, path)).resolves.toBeUndefined();
    expect(remove).toHaveBeenCalledTimes(1);
  });
  it('returns 503 without contacting Storage when no client is configured', async () => {
    await expect(
      new AttachmentStorageService(null).remove(bucket, path),
    ).rejects.toMatchObject({
      status: 503,
      message: 'Photo storage is not configured',
    });
    expect(from).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });
  it('sanitises returned provider errors without retrying', async () => {
    remove.mockResolvedValue({
      data: null,
      error: { message: 'Fictional private provider details' },
    });
    await expect(service.remove(bucket, path)).rejects.toMatchObject({
      status: 503,
      response: {
        statusCode: 503,
        message: 'Unable to remove photo',
        error: 'Service Unavailable',
      },
    });
    expect(remove).toHaveBeenCalledTimes(1);
  });
  it('sanitises network failures without retrying', async () => {
    remove.mockRejectedValue(
      new TypeError('Fictional private network details'),
    );
    await expect(service.remove(bucket, path)).rejects.toMatchObject({
      status: 503,
      message: 'Unable to remove photo',
    });
    expect(remove).toHaveBeenCalledTimes(1);
  });
  it('sanitises synchronous SDK errors', async () => {
    from.mockImplementation(() => {
      throw new Error('Fictional private SDK details');
    });
    await expect(service.remove(bucket, path)).rejects.toMatchObject({
      status: 503,
      message: 'Unable to remove photo',
    });
    expect(remove).not.toHaveBeenCalled();
  });
  it('awaits removal confirmation before reporting success', async () => {
    let release!: (result: RemovalResult) => void;
    remove.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    let confirmed = false;
    const request = service.remove(bucket, path).then(() => {
      confirmed = true;
    });
    await Promise.resolve();
    expect(confirmed).toBe(false);
    release({ data: [], error: null });
    await request;
    expect(confirmed).toBe(true);
  });
});
