import { readFileSync } from 'node:fs';
import { readEnvironment } from '../../src/config.js';
import { parse } from 'dotenv';

export function requireTestDatabaseUrl(input: NodeJS.ProcessEnv): string {
  const environment = readEnvironment(input);

  if (environment.NODE_ENV !== 'test' || !environment.DATABASE_URL) {
    throw new Error('Database tests require explicit test configuration');
  }

  const target = new URL(environment.DATABASE_URL);

  if (
    target.hostname !== '127.0.0.1' ||
    target.port !== '55433' ||
    target.pathname !== '/devicecare_test' ||
    decodeURIComponent(target.username) !== 'devicecare_test' ||
    target.searchParams.get('schema') !== 'public'
  ) {
    throw new Error('Database tests require the isolated local test database');
  }

  return environment.DATABASE_URL;
}

export function loadTestDatabaseUrl(): string {
  const contents = readFileSync('.env.test', 'utf8');
  const settings = parse(contents);

  return requireTestDatabaseUrl(settings);
}
