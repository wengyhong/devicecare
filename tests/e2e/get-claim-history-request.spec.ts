import type { Page } from '@playwright/test';
import {
  test,
  expect,
  fictionalClaimHistory,
  fictionalClaimDetails,
} from './helpers/auth-mock.js';

async function getHistory(page: Page, id = fictionalClaimDetails.id) {
  return page.evaluate(async (id) => {
    const modulePath = '/src/claims/get-claim-history.ts';
    const { getClaimHistory } = await import(modulePath);
    try {
      return { result: await getClaimHistory(id, 'fictional-history-token') };
    } catch (error) {
      return { error: error instanceof Error ? error.name : 'Unknown error' };
    }
  }, id);
}
const entry = fictionalClaimHistory[0];

test('GETs the selected claim history with the bearer token and validates its response', async ({
  page,
  services,
}) => {
  await page.goto('/');
  expect(await getHistory(page)).toEqual({
    result: { status: 'ready', data: fictionalClaimHistory },
  });
  expect(services.claimHistoryCalls).toEqual([
    {
      url: `http://127.0.0.1:3002/api/claims/${fictionalClaimDetails.id}/history`,
      method: 'GET',
      authorization: 'Bearer fictional-history-token',
    },
  ]);
});
test('encodes the target into one path segment', async ({ page, services }) => {
  services.getClaimHistory = (route) => route.fulfill({ status: 400 });
  await page.goto('/');
  const id = 'claim/other?role=ADMIN#fragment';
  expect(await getHistory(page, id)).toEqual({ result: { status: 'invalid' } });
  expect(new URL(services.claimHistoryCalls[0].url).pathname).toBe(
    `/api/claims/${encodeURIComponent(id)}/history`,
  );
});
test('accepts an empty history array', async ({ page, services }) => {
  services.getClaimHistory = (route) => route.fulfill({ json: [] });
  await page.goto('/');
  expect(await getHistory(page)).toEqual({
    result: { status: 'ready', data: [] },
  });
});
for (const [status, expected] of [
  [400, 'invalid'],
  [401, 'unauthenticated'],
  [403, 'forbidden'],
  [404, 'not_found'],
] as const) {
  test(`maps ${status} to ${expected} without needing an error JSON body`, async ({
    page,
    services,
  }) => {
    services.getClaimHistory = (route) =>
      route.fulfill({ status, body: 'not JSON' });
    await page.goto('/');
    expect(await getHistory(page)).toEqual({ result: { status: expected } });
  });
}
for (const status of [201, 500, 503]) {
  test(`rejects unexpected status ${status} without retrying`, async ({
    page,
    services,
  }) => {
    services.getClaimHistory = (route) => route.fulfill({ status });
    await page.goto('/');
    expect(await getHistory(page)).toEqual({ error: 'Error' });
    expect(services.claimHistoryCalls).toHaveLength(1);
  });
}
for (const { name, body } of [
  { name: 'non-array response', body: {} },
  { name: 'invalid event ID', body: [{ ...entry, id: 'invalid' }] },
  { name: 'zero version', body: [{ ...entry, claimVersion: 0 }] },
  { name: 'unknown action', body: [{ ...entry, action: 'UNKNOWN' }] },
  {
    name: 'missing initial status',
    body: [{ ...entry, fromStatus: undefined }],
  },
  { name: 'invalid target status', body: [{ ...entry, toStatus: 'UNKNOWN' }] },
  { name: 'invalid timestamp', body: [{ ...entry, createdAt: 'invalid' }] },
  {
    name: 'invalid actor UUID',
    body: [{ ...entry, actor: { ...entry.actor, id: 'invalid' } }],
  },
  {
    name: 'empty actor label',
    body: [{ ...entry, actor: { ...entry.actor, displayName: '' } }],
  },
  { name: 'missing changes', body: [{ ...entry, changes: undefined }] },
]) {
  test(`rejects ${name}`, async ({ page, services }) => {
    services.getClaimHistory = (route) => route.fulfill({ json: body });
    await page.goto('/');
    expect(await getHistory(page)).toEqual({ error: 'ZodError' });
  });
}
for (const changes of [
  null,
  ['fictional', { count: 2 }],
  { nested: { enabled: true }, previous: null },
]) {
  test(`preserves valid JSON changes ${JSON.stringify(changes)}`, async ({
    page,
    services,
  }) => {
    const data = [{ ...entry, changes }];
    services.getClaimHistory = (route) => route.fulfill({ json: data });
    await page.goto('/');
    expect(await getHistory(page)).toEqual({
      result: { status: 'ready', data },
    });
  });
}
test('propagates invalid JSON', async ({ page, services }) => {
  services.getClaimHistory = (route) =>
    route.fulfill({ contentType: 'application/json', body: '{' });
  await page.goto('/');
  expect(await getHistory(page)).toEqual({ error: 'SyntaxError' });
});
test('propagates network failures without retrying', async ({
  page,
  services,
}) => {
  services.getClaimHistory = (route) => route.abort('failed');
  await page.goto('/');
  expect(await getHistory(page)).toEqual({ error: 'TypeError' });
  expect(services.claimHistoryCalls).toHaveLength(1);
});
test('passes a cancelled signal through without requesting history', async ({
  page,
  services,
}) => {
  await page.goto('/');
  const result = await page.evaluate(async (id) => {
    const modulePath = '/src/claims/get-claim-history.ts';
    const { getClaimHistory } = await import(modulePath);
    const controller = new AbortController();
    controller.abort();
    try {
      await getClaimHistory(id, 'fictional-history-token', controller.signal);
      return 'unexpected success';
    } catch (error) {
      return error instanceof Error ? error.name : 'Unknown error';
    }
  }, fictionalClaimDetails.id);
  expect(result).toBe('AbortError');
  expect(services.claimHistoryCalls).toEqual([]);
});
test('rejects invalid configuration before fetching', async ({
  page,
  services,
}) => {
  await page.route('**/src/config.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `
    export const apiConfiguration = { valid: false, message: 'Fictional invalid API configuration' };
    export const authConfiguration = { valid: false, message: 'Fictional disabled Auth configuration' };
  `,
    }),
  );
  await page.goto('/');
  expect(await getHistory(page)).toEqual({ error: 'Error' });
  expect(services.claimHistoryCalls).toEqual([]);
});
