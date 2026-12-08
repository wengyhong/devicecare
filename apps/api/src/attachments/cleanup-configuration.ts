import type { Environment } from '../config.js';

export function requireCleanupConfiguration(environment: Environment) {
  const message =
    'Attachment cleanup requires configured local development services';

  if (
    environment.NODE_ENV !== 'development' ||
    !environment.DATABASE_URL ||
    !environment.SUPABASE_URL ||
    !environment.SUPABASE_STORAGE_SECRET_KEY
  ) {
    throw new Error(message);
  }

  let target: URL;
  try {
    target = new URL(environment.DATABASE_URL);
  } catch {
    throw new Error(message);
  }

  if (
    !['postgresql:', 'postgres:'].includes(target.protocol) ||
    target.hostname !== '127.0.0.1' ||
    target.port !== '55432' ||
    target.pathname !== '/devicecare_dev'
  ) {
    throw new Error(message);
  }

  return {
    databaseUrl: environment.DATABASE_URL,
    supabaseUrl: environment.SUPABASE_URL,
    storageSecretKey: environment.SUPABASE_STORAGE_SECRET_KEY,
    storageBucket: environment.SUPABASE_STORAGE_BUCKET,
    returnWindowDays: environment.RETURN_WINDOW_DAYS,
  };
}
