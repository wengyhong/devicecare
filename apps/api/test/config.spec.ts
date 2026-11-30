import { describe, expect, it } from '@jest/globals';
import { readEnvironment } from '../src/config.js';

describe('Database environment configuration', () => {
  it.each([
    'postgresql://127.0.0.1:55432/devicecare_dev',
    'postgres://127.0.0.1:55432/devicecare_dev',
  ])('accepts PostgreSQL URL %s', (databaseUrl) => {
    const environment = readEnvironment({
      DATABASE_URL: databaseUrl,
    });

    expect(environment.DATABASE_URL).toBe(databaseUrl);
  });

  it.each([
    '',
    'not-a-url',
    'https://example.invalid/database',
    'mysql://127.0.0.1:3306/devicecare_dev',
  ])('rejects invalid database URL %j', (databaseUrl) => {
    expect(() => readEnvironment({ DATABASE_URL: databaseUrl })).toThrow(
      'Invalid environment configuration: DATABASE_URL',
    );
  });

  it('does not expose the database URL in configuration errors', () => {
    expect(() =>
      readEnvironment({
        DATABASE_URL: 'https://example.invalid/DO_NOT_EXPOSE',
      }),
    ).toThrow(new Error('Invalid environment configuration: DATABASE_URL'));
  });
});
