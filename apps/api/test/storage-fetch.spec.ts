import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { storageFetch } from '../src/attachments/storage-fetch.js';
import { STORAGE_REQUEST_TIMEOUT_MS } from '../src/attachments/attachment-policy.js';

describe('Timed Storage fetch', () => {
  const url =
    'https://exampleproject.supabase.co/storage/v1/object/fictional-photos/photo.png';
  let timeout: AbortController;
  let nativeFetch: jest.SpiedFunction<typeof fetch>;
  let createTimeout: jest.SpiedFunction<typeof AbortSignal.timeout>;
  let response: Response;
  beforeEach(() => {
    timeout = new AbortController();
    createTimeout = jest
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(timeout.signal);
    response = new Response('{}', { status: 200 });
    nativeFetch = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (_input, init) => {
        init?.signal?.throwIfAborted();
        return response;
      });
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  function pendingFetch() {
    nativeFetch.mockImplementation(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (!signal) throw new Error('Missing abort signal in test');
          if (signal.aborted) reject(signal.reason);
          else
            signal.addEventListener(
              'abort',
              () => {
                reject(signal.reason);
              },
              { once: true },
            );
        }),
    );
  }

  it('forwards the request options and response while installing a 30-second timeout', async () => {
    const headers = { 'Content-Type': 'image/png' };
    const body = new Uint8Array([1, 2, 3]);
    await expect(
      storageFetch(url, { method: 'POST', headers, body }),
    ).resolves.toBe(response);
    expect(createTimeout).toHaveBeenCalledWith(30_000);
    expect(createTimeout).toHaveBeenCalledWith(STORAGE_REQUEST_TIMEOUT_MS);
    expect(nativeFetch).toHaveBeenCalledTimes(1);
    expect(nativeFetch).toHaveBeenCalledWith(url, {
      method: 'POST',
      headers,
      body,
      signal: timeout.signal,
    });
  });
  it('supports omitted request options', async () => {
    await expect(storageFetch(url)).resolves.toBe(response);
    expect(nativeFetch).toHaveBeenCalledWith(url, { signal: timeout.signal });
  });

  for (const source of ['caller', 'timeout']) {
    it(`cancels a pending request when the ${source} signal aborts without retrying`, async () => {
      pendingFetch();
      const caller = new AbortController();
      const failure = new DOMException(
        'Fictional cancellation',
        source === 'timeout' ? 'TimeoutError' : 'AbortError',
      );
      const pending = storageFetch(url, { signal: caller.signal });
      const rejected = expect(pending).rejects.toBe(failure);
      (source === 'caller' ? caller : timeout).abort(failure);
      await rejected;
      expect(nativeFetch).toHaveBeenCalledTimes(1);
      if (source === 'timeout') expect(caller.signal.aborted).toBe(false);
    });
  }

  it('preserves cancellation from a Request object when init supplies no signal', async () => {
    pendingFetch();
    const caller = new AbortController();
    const request = new Request(url, { signal: caller.signal });
    const failure = new DOMException(
      'Fictional request cancellation',
      'AbortError',
    );
    const pending = storageFetch(request);
    const rejected = expect(pending).rejects.toBe(failure);
    caller.abort(failure);
    await rejected;
    expect(nativeFetch.mock.calls[0]![0]).toBe(request);
  });
  it('gives an explicit init signal precedence over a Request signal', async () => {
    const requestCaller = new AbortController();
    const initCaller = new AbortController();
    const request = new Request(url, { signal: requestCaller.signal });
    await storageFetch(request, { signal: initCaller.signal });
    const combined = nativeFetch.mock.calls[0]![1]!.signal!;
    requestCaller.abort();
    expect(combined.aborted).toBe(false);
    initCaller.abort();
    expect(combined.aborted).toBe(true);
  });
  it('preserves an already-aborted caller signal', async () => {
    const failure = new DOMException(
      'Fictional prior cancellation',
      'AbortError',
    );
    const caller = new AbortController();
    caller.abort(failure);
    await expect(storageFetch(url, { signal: caller.signal })).rejects.toBe(
      failure,
    );
    expect(nativeFetch).toHaveBeenCalledTimes(1);
  });
  it('propagates network failure without retrying', async () => {
    const failure = new TypeError('Fictional network failure');
    nativeFetch.mockRejectedValue(failure);
    await expect(storageFetch(url)).rejects.toBe(failure);
    expect(nativeFetch).toHaveBeenCalledTimes(1);
  });
  it('returns HTTP error responses unchanged for the SDK to handle', async () => {
    const unavailable = new Response('{}', { status: 503 });
    nativeFetch.mockResolvedValue(unavailable);
    await expect(storageFetch(url)).resolves.toBe(unavailable);
    expect(nativeFetch).toHaveBeenCalledTimes(1);
  });
});
