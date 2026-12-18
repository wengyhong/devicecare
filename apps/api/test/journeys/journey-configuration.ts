import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'dotenv';
import { z } from 'zod';
import { requireTestDatabaseUrl } from '../helpers/test-database.js';

export const journeyAccounts = [
  'store1',
  'store2',
  'warehouse',
  'admin',
  'support',
] as const;
export type JourneyAccount = (typeof journeyAccounts)[number];
const password = z
  .string()
  .min(1)
  .refine(
    (value) =>
      !['REPLACE_LOCALLY', 'YOUR_ACTUAL_TEST_PASSWORD'].includes(value),
  );
const fields = {
  SUPABASE_URL: z.string().regex(/^https:\/\/[a-z0-9]+\.supabase\.co\/?$/),
  SUPABASE_PUBLISHABLE_KEY: z.string().startsWith('sb_publishable_').min(20),
  JOURNEY_STORE1_EMAIL: z.email(),
  JOURNEY_STORE1_PASSWORD: password,
  JOURNEY_STORE2_EMAIL: z.email(),
  JOURNEY_STORE2_PASSWORD: password,
  JOURNEY_WAREHOUSE_EMAIL: z.email(),
  JOURNEY_WAREHOUSE_PASSWORD: password,
  JOURNEY_ADMIN_EMAIL: z.email(),
  JOURNEY_ADMIN_PASSWORD: password,
  JOURNEY_SUPPORT_EMAIL: z.email(),
  JOURNEY_SUPPORT_PASSWORD: password,
};

export function parseJourneyConfiguration(
  input: Record<string, string | undefined>,
) {
  const result = z.strictObject(fields).safeParse(input);
  if (!result.success)
    throw new Error(
      'Journey configuration is incomplete or invalid. Check tests/journeys/.env; do not print its contents.',
    );
  const accounts = Object.fromEntries(
    journeyAccounts.map((account) => {
      const prefix = `JOURNEY_${account.toUpperCase()}`;
      return [
        account,
        {
          email: input[`${prefix}_EMAIL`]!,
          password: input[`${prefix}_PASSWORD`]!,
        },
      ];
    }),
  ) as Record<JourneyAccount, { email: string; password: string }>;
  const emails = Object.values(accounts).map((account) =>
    account.email.toLowerCase(),
  );
  if (
    new Set(emails).size !== 5 ||
    emails.some((email) => !email.startsWith('journey.'))
  )
    throw new Error('Use five distinct dedicated journey.* Auth accounts.');
  return {
    supabaseUrl: result.data.SUPABASE_URL.replace(/\/$/, ''),
    publishableKey: result.data.SUPABASE_PUBLISHABLE_KEY,
    accounts,
  };
}

export function loadJourneyConfiguration(root: string) {
  let settings: Record<string, string>;
  try {
    settings = parse(
      readFileSync(resolve(root, 'tests/journeys/.env'), 'utf8'),
    );
  } catch {
    throw new Error(
      'Create the private tests/journeys/.env from its example first.',
    );
  }
  return parseJourneyConfiguration(settings);
}

export function loadJourneyDatabaseUrl(root: string) {
  const settings = parse(
    readFileSync(resolve(root, 'apps/api/.env.test'), 'utf8'),
  );
  return requireTestDatabaseUrl(settings);
}

export const journeyApiOrigin = 'http://127.0.0.1:4002';
export const journeyWebOrigin = 'http://127.0.0.1:5175';
