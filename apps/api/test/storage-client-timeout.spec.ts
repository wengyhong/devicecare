import 'reflect-metadata';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { createStorageClient } from '../src/attachments/create-storage-client.js';
import { AttachmentStorageService } from '../src/attachments/attachment-storage.service.js';

describe('Timed requests through the real Supabase SDK', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each(['upload', 'remove', 'createSignedUrl'] as const)(
    'aborts %s through the configured fetch wrapper and returns sanitised 503',
    async (operation) => {
      const timeout = new AbortController();
      const createTimeout = jest
        .spyOn(AbortSignal, 'timeout')
        .mockReturnValue(timeout.signal);
      let signalStarted!: () => void;
      const started = new Promise<void>((resolve) => {
        signalStarted = resolve;
      });
      const nativeFetch = jest.spyOn(globalThis, 'fetch').mockImplementation(
        (_input, init) =>
          new Promise<Response>((_resolve, reject) => {
            const signal = init?.signal;
            if (!signal) throw new Error('Missing timeout signal');
            if (signal.aborted) reject(signal.reason);
            else
              signal.addEventListener(
                'abort',
                () => {
                  reject(signal.reason);
                },
                { once: true },
              );
            signalStarted();
          }),
      );
      const key = ['sb', 'secret', 'fictional-test-only'].join('_');
      const client = createStorageClient(
        'https://exampleproject.supabase.co',
        key,
      );
      const storage = new AttachmentStorageService(client);
      expect(nativeFetch).not.toHaveBeenCalled();

      const request =
        operation === 'upload'
          ? storage.upload(
              'fictional-photos',
              'claims/fictional.png',
              new Uint8Array([1, 2, 3]),
              'image/png',
            )
          : operation === 'remove'
            ? storage.remove('fictional-photos', 'claims/fictional.png')
            : storage.createSignedUrl(
                'fictional-photos',
                'claims/fictional.png',
              );
      const rejected = expect(request).rejects.toMatchObject({
        status: 503,
        message:
          operation === 'createSignedUrl'
            ? 'Unable to create photo access URL'
            : `Unable to ${operation} photo`,
      });
      await started;
      expect(createTimeout).toHaveBeenCalledWith(30_000);
      timeout.abort(
        new DOMException('Fictional timeout details', 'TimeoutError'),
      );
      await rejected;
      expect(nativeFetch).toHaveBeenCalledTimes(1);
      expect(nativeFetch.mock.calls[0]![1]!.signal!.aborted).toBe(true);
    },
  );
});
