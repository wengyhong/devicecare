import { authConfiguration } from '@/config';
import { createClient } from '@supabase/supabase-js';

export const supabase = authConfiguration.valid
  ? createClient(authConfiguration.url, authConfiguration.publishableKey)
  : null;
