import { describe, expect, it } from '@jest/globals';
import { readEnvironment } from '../src/config.js';
import { requireCleanupConfiguration } from '../src/attachments/cleanup-configuration.js';

describe('Development attachment cleanup configuration guard', () => {
  const key = ['sb', 'secret', 'fictional-test-only'].join('_');
  const environment = readEnvironment({
    NODE_ENV: 'development',
    DATABASE_URL: 'postgresql://127.0.0.1:55432/devicecare_dev?schema=public',
    SUPABASE_URL: 'https://exampleproject.supabase.co',
    SUPABASE_STORAGE_SECRET_KEY: key,
  });
  const message =
    'Attachment cleanup requires configured local development services';

  it('returns the required settings for the guarded local database and configured hosted Storage', () => {
    expect(requireCleanupConfiguration(environment)).toEqual({
      databaseUrl: environment.DATABASE_URL,
      supabaseUrl: environment.SUPABASE_URL,
      storageSecretKey: key,
      storageBucket: 'devicecare-claim-photos',
      returnWindowDays: 14,
    });
  });
  it('preserves a validated custom bucket and policy setting', () => {
    expect(
      requireCleanupConfiguration({
        ...environment,
        SUPABASE_STORAGE_BUCKET: 'fictional-custom-photos',
        RETURN_WINDOW_DAYS: 30,
      }),
    ).toMatchObject({
      storageBucket: 'fictional-custom-photos',
      returnWindowDays: 30,
    });
  });
  it('accepts the supported postgres protocol alias', () => {
    const databaseUrl = 'postgres://127.0.0.1:55432/devicecare_dev';
    expect(
      requireCleanupConfiguration({ ...environment, DATABASE_URL: databaseUrl })
        .databaseUrl,
    ).toBe(databaseUrl);
  });
  it.each(['test', 'production'] as const)(
    'refuses NODE_ENV=%s',
    (NODE_ENV) => {
      expect(() =>
        requireCleanupConfiguration({ ...environment, NODE_ENV }),
      ).toThrow(new Error(message));
    },
  );
  it.each([
    'DATABASE_URL',
    'SUPABASE_URL',
    'SUPABASE_STORAGE_SECRET_KEY',
  ] as const)('requires %s', (field) => {
    expect(() =>
      requireCleanupConfiguration({ ...environment, [field]: undefined }),
    ).toThrow(new Error(message));
  });
  it.each([
    {
      name: 'test database',
      url: 'postgresql://127.0.0.1:55433/devicecare_test',
    },
    {
      name: 'remote host',
      url: 'postgresql://fictional:DO_NOT_EXPOSE@remote.invalid:55432/devicecare_dev',
    },
    {
      name: 'localhost alias',
      url: 'postgresql://localhost:55432/devicecare_dev',
    },
    { name: 'wrong port', url: 'postgresql://127.0.0.1:5432/devicecare_dev' },
    { name: 'omitted port', url: 'postgresql://127.0.0.1/devicecare_dev' },
    {
      name: 'another database',
      url: 'postgresql://127.0.0.1:55432/devicecare_staging',
    },
    {
      name: 'similar database name',
      url: 'postgresql://127.0.0.1:55432/devicecare_dev_backup',
    },
    { name: 'wrong protocol', url: 'https://127.0.0.1:55432/devicecare_dev' },
    { name: 'malformed URL', url: 'DO_NOT_EXPOSE' },
  ])('rejects $name without leaking configuration values', ({ url }) => {
    expect(() =>
      requireCleanupConfiguration({ ...environment, DATABASE_URL: url }),
    ).toThrow(new Error(message));
  });
});
