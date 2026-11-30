import { describe, expect, it } from '@jest/globals';
import { requireTestDatabaseUrl } from './helpers/test-database.js';

describe('Test database target guard', () => {
  it('accepts the isolated test database', () => {
    const databaseUrl =
      'postgresql://devicecare_test@127.0.0.1:55433/devicecare_test?schema=public';

    expect(
      requireTestDatabaseUrl({
        NODE_ENV: 'test',
        DATABASE_URL: databaseUrl,
      }),
    ).toBe(databaseUrl);
  });

  it('rejects the development database even in test mode', () => {
    expect(() =>
      requireTestDatabaseUrl({
        NODE_ENV: 'test',
        DATABASE_URL:
          'postgresql://devicecare@127.0.0.1:55432/devicecare_dev?schema=public',
      }),
    ).toThrow('Database tests require the isolated local test database');
  });
});
