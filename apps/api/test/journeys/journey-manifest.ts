import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import type { createJourneyFixtures } from './create-journey-fixtures.js';

const store = z.strictObject({ id: z.uuid(), code: z.string() });
const staff = z.strictObject({ id: z.uuid(), authUserId: z.uuid() });
export const journeyManifestSchema = z.strictObject({
  runId: z.uuid(),
  stores: z.strictObject({ store1: store, store2: store }),
  staff: z.strictObject({
    store1: staff,
    store2: staff,
    warehouse: staff,
    admin: staff,
    support: staff,
  }),
});
export type JourneyManifest = z.infer<typeof journeyManifestSchema>;
export const journeyRuntimePath = (root: string) =>
  resolve(root, '.journey-runtime');

export function toJourneyManifest(
  fixtures: Awaited<ReturnType<typeof createJourneyFixtures>>,
): JourneyManifest {
  const stores = {
    store1: {
      id: fixtures.stores.store1.id,
      code: fixtures.stores.store1.code,
    },
    store2: {
      id: fixtures.stores.store2.id,
      code: fixtures.stores.store2.code,
    },
  };
  const profile = (account: keyof typeof fixtures.staff) => ({
    id: fixtures.staff[account].id,
    authUserId: fixtures.staff[account].authUserId,
  });
  return journeyManifestSchema.parse({
    runId: fixtures.runId,
    stores,
    staff: {
      store1: profile('store1'),
      store2: profile('store2'),
      warehouse: profile('warehouse'),
      admin: profile('admin'),
      support: profile('support'),
    },
  });
}

export function readJourneyManifest(root: string): JourneyManifest {
  try {
    return journeyManifestSchema.parse(
      JSON.parse(
        readFileSync(
          resolve(journeyRuntimePath(root), 'fixtures.json'),
          'utf8',
        ),
      ),
    );
  } catch {
    throw new Error(
      'Journey fixture manifest is missing or invalid. Run the guarded journey setup.',
    );
  }
}
