import { createClient } from '@supabase/supabase-js';
import { SupabaseTokenService } from '../../src/auth/supabase-token.service.js';

export async function authenticateJourneyAccount(
  supabaseUrl: string,
  publishableKey: string,
  email: string,
  password: string,
): Promise<string> {
  const client = createClient(supabaseUrl, publishableKey, {
    global: {
      fetch: (input, options) => {
        const signals = [AbortSignal.timeout(10000)];
        if (options?.signal) signals.push(options.signal);
        return fetch(input, { ...options, signal: AbortSignal.any(signals) });
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  let signedIn = false;
  let authUserId: string | undefined;
  let failure: Error | undefined;
  try {
    const { data, error } = await client.auth.signInWithPassword({
      email,
      password,
    });
    signedIn = Boolean(data.session);
    if (error || !data.user || !data.session) throw new Error();
    const claims = await new SupabaseTokenService(supabaseUrl).verify(
      data.session.access_token,
    );
    if (claims.sub !== data.user.id) throw new Error();
    authUserId = claims.sub;
  } catch {
    failure = new Error(
      'Journey account authentication or token verification failed.',
    );
  } finally {
    if (signedIn) {
      try {
        const { error } = await client.auth.signOut({ scope: 'local' });
        if (error)
          failure ??= new Error('Journey setup session cleanup failed.');
      } catch {
        failure ??= new Error('Journey setup session cleanup failed.');
      }
    }
  }
  if (failure || !authUserId)
    throw failure ?? new Error('Journey account authentication failed.');
  return authUserId;
}
