import type { FactoryProvider } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { createStorageClient } from './create-storage-client.js';
export const STORAGE_CLIENT = Symbol('STORAGE_CLIENT');

export function createStorageClientProvider(
  supabaseUrl: string,
  secretKey: string | undefined,
): FactoryProvider<SupabaseClient | null> {
  return {
    provide: STORAGE_CLIENT,
    useFactory: () =>
      secretKey === undefined
        ? null
        : createStorageClient(supabaseUrl, secretKey),
  };
}

export const STORAGE_BUCKET = Symbol('STORAGE_BUCKET');
