import { STORAGE_REQUEST_TIMEOUT_MS } from './attachment-policy.js';

export const storageFetch: typeof fetch = (input, init) => {
  const timeoutSignal = AbortSignal.timeout(STORAGE_REQUEST_TIMEOUT_MS);

  const callerSignal =
    init?.signal ?? (input instanceof Request ? input.signal : undefined);

  const signal = callerSignal
    ? AbortSignal.any([callerSignal, timeoutSignal])
    : timeoutSignal;

  return fetch(input, { ...init, signal });
};
