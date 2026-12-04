import { describe, expect, it } from '@jest/globals';
import { readEnvironment } from '../src/config.js';

describe('Fictional return-window configuration', () => {
  it('defaults to 14 days when the setting is omitted', () => {
    expect(readEnvironment({}).RETURN_WINDOW_DAYS).toBe(14);
  });

  it.each([
    { value: '1', expected: 1 },
    { value: '14', expected: 14 },
    { value: '30', expected: 30 },
  ])('converts $value to the numeric policy setting', ({ value, expected }) => {
    expect(
      readEnvironment({ RETURN_WINDOW_DAYS: value }).RETURN_WINDOW_DAYS,
    ).toBe(expected);
  });

  it.each([
    '0',
    '-1',
    '1.5',
    '',
    '   ',
    'not-a-number',
    '14days',
    'NaN',
    'Infinity',
    '-Infinity',
    '9007199254740992',
  ])('rejects invalid value %j without exposing it in the error', (value) => {
    expect(() => readEnvironment({ RETURN_WINDOW_DAYS: value })).toThrow(
      new Error('Invalid environment configuration: RETURN_WINDOW_DAYS'),
    );
  });
});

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
