import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  cleanupJourneyRuntime,
  prepareJourneyRuntime,
} from './journeys/journey-runtime.js';

describe('Journey runtime safety boundaries', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'devicecare-journey-'));
    mkdirSync(join(root, 'apps/api'), { recursive: true });
    mkdirSync(join(root, 'tests/journeys'), { recursive: true });
    mkdirSync(join(root, '.journey-runtime/lock'), { recursive: true });
    writeFileSync(
      join(root, 'apps/api/.env.test'),
      'NODE_ENV=test\nDATABASE_URL=postgresql://devicecare_test:fictional@127.0.0.1:55433/devicecare_test?schema=public\n',
    );
    const accounts = ['STORE1', 'STORE2', 'WAREHOUSE', 'ADMIN', 'SUPPORT']
      .map(
        (name) =>
          `JOURNEY_${name}_EMAIL=journey.${name.toLowerCase()}@example.com\nJOURNEY_${name}_PASSWORD=fictional-password`,
      )
      .join('\n');
    writeFileSync(
      join(root, 'tests/journeys/.env'),
      `SUPABASE_URL=https://fictionalproject.supabase.co\nSUPABASE_PUBLISHABLE_KEY=sb_publishable_fictional_test_only\n${accounts}\n`,
    );
  });
  afterEach(() => {
    for (const file of [
      'apps/api/.env.test',
      'tests/journeys/.env',
      '.journey-runtime/fixtures.json',
      '.journey-runtime/lock/owner.json',
    ]) {
      const path = join(root, file);
      if (existsSync(path)) unlinkSync(path);
    }
    for (const directory of [
      'apps/api',
      'apps',
      'tests/journeys',
      'tests',
      '.journey-runtime/lock',
      '.journey-runtime',
    ]) {
      if (existsSync(join(root, directory))) rmdirSync(join(root, directory));
    }
    rmdirSync(root);
  });

  it('refuses an existing run lock before authenticating or writing database fixtures', async () => {
    await expect(prepareJourneyRuntime(root)).rejects.toThrow(
      'Journey setup is locked',
    );
    expect(existsSync(join(root, '.journey-runtime/fixtures.json'))).toBe(
      false,
    );
  });

  it('does not remove another active owner process lock', async () => {
    writeFileSync(
      join(root, '.journey-runtime/lock/owner.json'),
      JSON.stringify({ pid: process.pid }),
    );
    await expect(cleanupJourneyRuntime(root, -1)).rejects.toThrow(
      'Another journey process',
    );
    expect(existsSync(join(root, '.journey-runtime/lock/owner.json'))).toBe(
      true,
    );
  });

  it('rejects a development database before modifying the recovery journal', async () => {
    writeFileSync(
      join(root, 'apps/api/.env.test'),
      'NODE_ENV=test\nDATABASE_URL=postgresql://devicecare:fictional@127.0.0.1:55432/devicecare_dev?schema=public\n',
    );
    writeFileSync(join(root, '.journey-runtime/fixtures.json'), '{}');
    await expect(cleanupJourneyRuntime(root)).rejects.toThrow(
      'isolated local test database',
    );
    expect(existsSync(join(root, '.journey-runtime/fixtures.json'))).toBe(true);
  });
});
