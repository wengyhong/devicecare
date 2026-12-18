import 'reflect-metadata';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { PrismaService } from '../../src/database/prisma.service.js';
import { authenticateJourneyAccount } from './authenticate-journey-account.js';
import { createJourneyFixtures } from './create-journey-fixtures.js';
import type { JourneyAuthUserIds } from './create-journey-fixtures.js';
import {
  journeyAccounts,
  loadJourneyConfiguration,
  loadJourneyDatabaseUrl,
} from './journey-configuration.js';
import {
  journeyRuntimePath,
  readJourneyManifest,
  toJourneyManifest,
} from './journey-manifest.js';
import { cleanupJourneyData } from './cleanup-journey-data.js';

export async function prepareJourneyRuntime(
  root: string,
  ownerPid = process.pid,
) {
  const databaseUrl = loadJourneyDatabaseUrl(root);
  const configuration = loadJourneyConfiguration(root);
  const runtime = journeyRuntimePath(root);
  mkdirSync(runtime, { recursive: true });
  const lock = resolve(runtime, 'lock');
  try {
    mkdirSync(lock);
  } catch {
    throw new Error(
      'Journey setup is locked. Stop any other journey run; use npm run journey:cleanup after an interrupted run.',
    );
  }
  const manifestPath = resolve(runtime, 'fixtures.json');
  if (existsSync(manifestPath)) {
    rmdirSync(lock);
    throw new Error(
      'Previous journey fixtures remain. Run npm run journey:cleanup first.',
    );
  }
  writeFileSync(resolve(lock, 'owner.json'), JSON.stringify({ pid: ownerPid }));
  const prisma = new PrismaService(databaseUrl);
  try {
    const results = await Promise.allSettled(
      journeyAccounts.map(async (account) => {
        const credentials = configuration.accounts[account];
        const id = await authenticateJourneyAccount(
          configuration.supabaseUrl,
          configuration.publishableKey,
          credentials.email,
          credentials.password,
        );
        return [account, id] as const;
      }),
    );
    if (results.some((result) => result.status === 'rejected'))
      throw new Error(
        'Unable to authenticate all journey accounts. Check private credentials and Supabase connectivity.',
      );
    const authUserIds = Object.fromEntries(
      results.flatMap((result) =>
        result.status === 'fulfilled' ? [result.value] : [],
      ),
    ) as JourneyAuthUserIds;
    if (new Set(Object.values(authUserIds)).size !== 5)
      throw new Error('Journey Auth identities must be distinct.');
    await prisma.$transaction(
      async (tx) => {
        const fixtures = await createJourneyFixtures(tx, authUserIds);
        // Journal IDs before commit so an interrupted setup can be cleaned safely.
        writeFileSync(
          manifestPath,
          JSON.stringify(toJourneyManifest(fixtures)),
          { mode: 0o600 },
        );
      },
      { timeout: 15000 },
    );
  } catch {
    if (existsSync(manifestPath)) {
      await cleanupJourneyData(prisma, readJourneyManifest(root));
      unlinkSync(manifestPath);
    }
    unlinkSync(resolve(lock, 'owner.json'));
    rmdirSync(lock);
    throw new Error(
      'Journey setup failed. Check dedicated account credentials, network access, and isolated database availability.',
    );
  } finally {
    await prisma.$disconnect();
  }
}

export async function cleanupJourneyRuntime(
  root: string,
  ownerPid = process.pid,
) {
  const databaseUrl = loadJourneyDatabaseUrl(root);
  const runtime = journeyRuntimePath(root);
  const lock = resolve(runtime, 'lock');
  const ownerPath = resolve(lock, 'owner.json');
  if (existsSync(ownerPath)) {
    const { pid } = JSON.parse(readFileSync(ownerPath, 'utf8')) as {
      pid: number;
    };
    if (pid !== ownerPid) {
      let active = false;
      try {
        process.kill(pid, 0);
        active = true;
      } catch {
        /* Owner process exited. */
      }
      if (active)
        throw new Error(
          'Another journey process still owns the fixtures. Stop it before cleanup.',
        );
    }
  }
  const manifestPath = resolve(runtime, 'fixtures.json');
  if (existsSync(manifestPath)) {
    const prisma = new PrismaService(databaseUrl);
    try {
      await cleanupJourneyData(prisma, readJourneyManifest(root));
    } finally {
      await prisma.$disconnect();
    }
    unlinkSync(manifestPath);
  }
  if (existsSync(ownerPath)) unlinkSync(ownerPath);
  if (existsSync(lock)) rmdirSync(lock);
}
