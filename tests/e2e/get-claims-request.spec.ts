import type { Page } from '@playwright/test';
import { test, expect, fictionalClaimList } from './helpers/auth-mock.js';

async function getClaims(
  page: Page,
  query: { page: number; pageSize: number; status?: string } = {
    page: 1,
    pageSize: 20,
  },
) {
  return page.evaluate(async (query) => {
    const modulePath = '/src/claims/get-claims.ts';
    const { getClaims } = await import(modulePath);
    try {
      return { result: await getClaims(query, 'fictional-list-token') };
    } catch (error) {
      return {
        error: error instanceof Error ? error.name : 'Unknown error',
        message: error instanceof Error ? error.message : '',
      };
    }
  }, query);
}

test('sends numeric pagination as URL strings and a bearer token, omitting absent status', async ({
  page,
  services,
}) => {
  await page.goto('/');
  expect(await getClaims(page)).toEqual({
    result: { status: 'ready', data: fictionalClaimList },
  });
  expect(services.claimListCalls).toHaveLength(1);
  const call = services.claimListCalls[0];
  const url = new URL(call.url);
  expect(url.origin).toBe('http://127.0.0.1:3002');
  expect(url.pathname).toBe('/api/claims');
  expect([...url.searchParams.entries()]).toEqual([
    ['page', '1'],
    ['pageSize', '20'],
  ]);
  expect(call.method).toBe('GET');
  expect(call.authorization).toBe('Bearer fictional-list-token');
});

for (const status of [
  'SUBMITTED',
  'ASSESSMENT',
  'DECISION_PENDING',
  'ACTION_IN_PROGRESS',
  'RESOLVED',
]) {
  test(`encodes the ${status} filter and accepts it in the response`, async ({
    page,
    services,
  }) => {
    const data = {
      ...fictionalClaimList,
      page: 2,
      pageSize: 1,
      items: [{ ...fictionalClaimList.items[0], status }],
    };
    services.getClaims = (route) => route.fulfill({ json: data });
    await page.goto('/');
    expect(await getClaims(page, { page: 2, pageSize: 1, status })).toEqual({
      result: { status: 'ready', data },
    });
    expect([
      ...new URL(services.claimListCalls[0].url).searchParams.entries(),
    ]).toEqual([
      ['page', '2'],
      ['pageSize', '1'],
      ['status', status],
    ]);
  });
}

test('accepts an empty page while preserving total and pagination', async ({
  page,
  services,
}) => {
  const data = { items: [], total: 3, page: 10, pageSize: 20 };
  services.getClaims = (route) => route.fulfill({ json: data });
  await page.goto('/');
  expect(await getClaims(page, { page: 10, pageSize: 20 })).toEqual({
    result: { status: 'ready', data },
  });
});

for (const [status, expected] of [
  [400, 'invalid'],
  [401, 'unauthenticated'],
  [403, 'forbidden'],
] as const) {
  test(`maps ${status} to ${expected} without parsing an error body`, async ({
    page,
    services,
  }) => {
    services.getClaims = (route) => route.fulfill({ status, body: 'not JSON' });
    await page.goto('/');
    expect(await getClaims(page)).toEqual({ result: { status: expected } });
  });
}

for (const status of [201, 404, 429, 500, 503]) {
  test(`rejects unexpected status ${status} without automatic retry`, async ({
    page,
    services,
  }) => {
    services.getClaims = (route) => route.fulfill({ status });
    await page.goto('/');
    expect(await getClaims(page)).toEqual({
      error: 'Error',
      message: 'Unable to load claims. Please try again.',
    });
    expect(services.claimListCalls).toHaveLength(1);
  });
}

const item = fictionalClaimList.items[0];
for (const { name, body } of [
  { name: 'null body', body: null },
  { name: 'missing pagination', body: { items: [] } },
  { name: 'non-array items', body: { ...fictionalClaimList, items: {} } },
  {
    name: 'too many items',
    body: {
      ...fictionalClaimList,
      items: Array.from({ length: 101 }, () => item),
    },
  },
  { name: 'negative total', body: { ...fictionalClaimList, total: -1 } },
  { name: 'fractional total', body: { ...fictionalClaimList, total: 1.5 } },
  { name: 'string total', body: { ...fictionalClaimList, total: '1' } },
  { name: 'zero page', body: { ...fictionalClaimList, page: 0 } },
  { name: 'overlarge page', body: { ...fictionalClaimList, page: 10001 } },
  { name: 'string page', body: { ...fictionalClaimList, page: '1' } },
  { name: 'zero page size', body: { ...fictionalClaimList, pageSize: 0 } },
  {
    name: 'overlarge page size',
    body: { ...fictionalClaimList, pageSize: 101 },
  },
  { name: 'string page size', body: { ...fictionalClaimList, pageSize: '20' } },
  {
    name: 'invalid UUID',
    body: { ...fictionalClaimList, items: [{ ...item, id: 'invalid' }] },
  },
  {
    name: 'invalid claim type',
    body: { ...fictionalClaimList, items: [{ ...item, type: 'REPAIR' }] },
  },
  {
    name: 'invalid status',
    body: { ...fictionalClaimList, items: [{ ...item, status: 'UNKNOWN' }] },
  },
  {
    name: 'date-only creation timestamp',
    body: {
      ...fictionalClaimList,
      items: [{ ...item, createdAt: '2026-12-03' }],
    },
  },
  {
    name: 'empty serial',
    body: { ...fictionalClaimList, items: [{ ...item, serialNumber: '' }] },
  },
  {
    name: 'overlong serial',
    body: {
      ...fictionalClaimList,
      items: [{ ...item, serialNumber: 'A'.repeat(101) }],
    },
  },
  {
    name: 'missing store',
    body: { ...fictionalClaimList, items: [{ ...item, store: null }] },
  },
  {
    name: 'empty store code',
    body: {
      ...fictionalClaimList,
      items: [{ ...item, store: { ...item.store, code: '' } }],
    },
  },
  {
    name: 'overlong store code',
    body: {
      ...fictionalClaimList,
      items: [{ ...item, store: { ...item.store, code: 'A'.repeat(21) } }],
    },
  },
  {
    name: 'empty store name',
    body: {
      ...fictionalClaimList,
      items: [{ ...item, store: { ...item.store, name: '' } }],
    },
  },
  {
    name: 'overlong store name',
    body: {
      ...fictionalClaimList,
      items: [{ ...item, store: { ...item.store, name: 'A'.repeat(101) } }],
    },
  },
]) {
  test(`rejects a malformed response with ${name}`, async ({
    page,
    services,
  }) => {
    services.getClaims = (route) => route.fulfill({ json: body });
    await page.goto('/');
    expect(await getClaims(page)).toMatchObject({ error: 'ZodError' });
  });
}

test('propagates invalid JSON from a successful response', async ({
  page,
  services,
}) => {
  services.getClaims = (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{' });
  await page.goto('/');
  expect(await getClaims(page)).toMatchObject({ error: 'SyntaxError' });
});

test('propagates a network failure without retrying', async ({
  page,
  services,
}) => {
  services.getClaims = (route) => route.abort('failed');
  await page.goto('/');
  expect(await getClaims(page)).toMatchObject({ error: 'TypeError' });
  expect(services.claimListCalls).toHaveLength(1);
});

test('passes an already aborted signal through without sending a request', async ({
  page,
  services,
}) => {
  await page.goto('/');
  const outcome = await page.evaluate(async () => {
    const modulePath = '/src/claims/get-claims.ts';
    const { getClaims } = await import(modulePath);
    const controller = new AbortController();
    controller.abort();
    try {
      await getClaims(
        { page: 1, pageSize: 20 },
        'fictional-list-token',
        controller.signal,
      );
      return 'unexpected success';
    } catch (error) {
      return error instanceof Error ? error.name : 'Unknown error';
    }
  });
  expect(outcome).toBe('AbortError');
  expect(services.claimListCalls).toEqual([]);
});

test('rejects invalid API configuration before requesting claims', async ({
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
  expect(await getClaims(page)).toEqual({
    error: 'Error',
    message: 'Fictional invalid API configuration',
  });
  expect(services.claimListCalls).toEqual([]);
});
