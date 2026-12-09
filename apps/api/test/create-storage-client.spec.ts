import { afterEach, describe, expect, it, jest } from '@jest/globals';
import type { SupabaseClient } from '@supabase/supabase-js';
import { storageFetch } from '../src/attachments/storage-fetch.js';

const sdkCreateClient =
  jest.fn<(url: string, key: string, options: unknown) => SupabaseClient>();
jest.unstable_mockModule('@supabase/supabase-js', () => ({
  createClient: sdkCreateClient,
}));
const { createStorageClient } =
  await import('../src/attachments/create-storage-client.js');

describe('Backend Storage client factory', () => {
  afterEach(() => {
    sdkCreateClient.mockReset();
  });

  it('uses supplied project credentials and disables user-session behaviour', () => {
    const client = { storage: {} } as unknown as SupabaseClient;
    sdkCreateClient.mockReturnValue(client);
    const url = 'https://exampleproject.supabase.co';
    const key = ['sb', 'secret', 'fictional-test-only'].join('_');

    expect(createStorageClient(url, key)).toBe(client);
    expect(sdkCreateClient).toHaveBeenCalledTimes(1);
    expect(sdkCreateClient).toHaveBeenCalledWith(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: { fetch: storageFetch },
    });
  });
});
