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

describe('Supabase environment configuration', () => {
  it.each([
    'https://exampleproject.supabase.co',
    'https://exampleproject.supabase.co/',
  ])('normalises project URL %s', (supabaseUrl) => {
    const environment = readEnvironment({
      SUPABASE_URL: supabaseUrl,
    });

    expect(environment.SUPABASE_URL).toBe('https://exampleproject.supabase.co');
  });

  it('allows omission for commands that do not use Supabase', () => {
    expect(readEnvironment({}).SUPABASE_URL).toBeUndefined();
  });

  it.each([
    '',
    'not-a-url',
    'http://exampleproject.supabase.co',
    'https://example.invalid',
    'https://user:NOT_A_REAL_SECRET@exampleproject.supabase.co',
    'https://exampleproject.supabase.co:8443',
    'https://exampleproject.supabase.co/auth/v1',
    'https://exampleproject.supabase.co?example=value',
    'https://exampleproject.supabase.co#fragment',
    'https://exampleproject.supabase.co.evil.invalid',
    'https://nested.exampleproject.supabase.co',
    'https://supabase.co',
    'https://exampleproject.supabase.co//',
    ' https://exampleproject.supabase.co',
    'https://exampleproject.supabase.co ',
  ])(
    'rejects invalid project URL %j without exposing its value',
    (supabaseUrl) => {
      expect(() => readEnvironment({ SUPABASE_URL: supabaseUrl })).toThrow(
        new Error('Invalid environment configuration: SUPABASE_URL'),
      );
    },
  );
});
