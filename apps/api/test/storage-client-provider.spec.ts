import 'reflect-metadata';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { SupabaseClient } from '@supabase/supabase-js';

const factory = jest.fn<(url: string, key: string) => SupabaseClient>();
jest.unstable_mockModule('../src/attachments/create-storage-client.js', () => ({
  createStorageClient: factory,
}));
const { createStorageClientProvider, STORAGE_CLIENT } =
  await import('../src/attachments/storage-client.provider.js');

describe('Storage client dependency provider', () => {
  afterEach(() => {
    factory.mockReset();
  });

  it('resolves null without constructing a client when credentials are omitted', async () => {
    const module = await Test.createTestingModule({
      providers: [
        createStorageClientProvider(
          'https://exampleproject.supabase.co',
          undefined,
        ),
      ],
    }).compile();
    try {
      expect(module.get(STORAGE_CLIENT)).toBeNull();
      expect(factory).not.toHaveBeenCalled();
    } finally {
      await module.close();
    }
  });

  it('constructs one shared client using the supplied credentials', async () => {
    const client = { storage: {} } as unknown as SupabaseClient;
    factory.mockReturnValue(client);
    const url = 'https://exampleproject.supabase.co';
    const key = ['sb', 'secret', 'fictional-test-only'].join('_');
    const module = await Test.createTestingModule({
      providers: [createStorageClientProvider(url, key)],
    }).compile();
    try {
      expect(module.get(STORAGE_CLIENT)).toBe(client);
      expect(module.get(STORAGE_CLIENT)).toBe(client);
      expect(factory).toHaveBeenCalledTimes(1);
      expect(factory).toHaveBeenCalledWith(url, key);
    } finally {
      await module.close();
    }
  });
});
