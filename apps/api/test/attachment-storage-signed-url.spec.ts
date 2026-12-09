import 'reflect-metadata';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AttachmentStorageService } from '../src/attachments/attachment-storage.service.js';
import { ATTACHMENT_URL_TTL_SECONDS } from '../src/attachments/attachment-policy.js';

describe('Attachment Storage signed URL adapter', () => {
  const bucket = 'fictional-private-photos';
  const path = 'claims/fictional/photo.png';
  const signedUrl = 'https://example.invalid/fictional-photo?token=fictional';
  type Result = {
    data: { signedUrl?: string } | null;
    error: { message: string } | null;
  };
  const sign = jest.fn<(path: string, seconds: number) => Promise<Result>>();
  const from = jest.fn<(bucket: string) => { createSignedUrl: typeof sign }>();
  const service = new AttachmentStorageService({
    storage: { from },
  } as unknown as SupabaseClient);
  const failure = { status: 503, message: 'Unable to create photo access URL' };

  beforeEach(() => {
    sign.mockReset().mockResolvedValue({ data: { signedUrl }, error: null });
    from.mockReset().mockReturnValue({ createSignedUrl: sign });
  });

  it('signs the supplied object for the policy duration and returns the provider URL', async () => {
    await expect(service.createSignedUrl(bucket, path)).resolves.toBe(
      signedUrl,
    );
    expect(from).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith(bucket);
    expect(sign).toHaveBeenCalledTimes(1);
    expect(sign).toHaveBeenCalledWith(path, ATTACHMENT_URL_TTL_SECONDS);
    expect(ATTACHMENT_URL_TTL_SECONDS).toBe(60);
  });

  it('rejects missing configuration before contacting Storage', async () => {
    await expect(
      new AttachmentStorageService(null).createSignedUrl(bucket, path),
    ).rejects.toMatchObject({
      status: 503,
      message: 'Photo storage is not configured',
    });
    expect(from).not.toHaveBeenCalled();
    expect(sign).not.toHaveBeenCalled();
  });

  it('sanitises provider errors even if a URL is also returned', async () => {
    sign.mockResolvedValue({
      data: { signedUrl },
      error: { message: 'Fictional private provider details' },
    });
    await expect(service.createSignedUrl(bucket, path)).rejects.toMatchObject(
      failure,
    );
    expect(sign).toHaveBeenCalledTimes(1);
  });

  it.each([{ data: null }, { data: {} }, { data: { signedUrl: '' } }])(
    'rejects a missing URL: %j',
    async ({ data }) => {
      sign.mockResolvedValue({ data, error: null });
      await expect(service.createSignedUrl(bucket, path)).rejects.toMatchObject(
        failure,
      );
      expect(sign).toHaveBeenCalledTimes(1);
    },
  );

  it('sanitises network rejection without retrying', async () => {
    sign.mockRejectedValue(new TypeError('Fictional private network details'));
    await expect(service.createSignedUrl(bucket, path)).rejects.toMatchObject(
      failure,
    );
    expect(sign).toHaveBeenCalledTimes(1);
  });

  it('sanitises synchronous SDK errors', async () => {
    from.mockImplementation(() => {
      throw new Error('Fictional private SDK details');
    });
    await expect(service.createSignedUrl(bucket, path)).rejects.toMatchObject(
      failure,
    );
    expect(sign).not.toHaveBeenCalled();
  });

  it('waits for provider confirmation before returning a URL', async () => {
    let release!: (result: Result) => void;
    sign.mockReturnValue(
      new Promise<Result>((resolve) => {
        release = resolve;
      }),
    );
    let settled = false;
    const pending = service.createSignedUrl(bucket, path).then((url) => {
      settled = true;
      return url;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    release({ data: { signedUrl }, error: null });
    await expect(pending).resolves.toBe(signedUrl);
    expect(settled).toBe(true);
  });
});
