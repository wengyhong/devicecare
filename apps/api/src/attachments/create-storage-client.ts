import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { storageFetch } from './storage-fetch.js';

export function createStorageClient(
  supabaseUrl: string,
  secretKey: string,
): SupabaseClient {
  return createClient(supabaseUrl, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: storageFetch,
    },
  });
}
