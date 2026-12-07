import type { Page } from '@playwright/test';
import { test, expect, fictionalCreatedClaim } from './helpers/auth-mock.js';

const input = {
  purchaseRecordId: fictionalCreatedClaim.purchaseRecordId,
  type: 'WARRANTY',
  description: ' Fictional device does not power on. ',
};

// Import the actual Vite-served request helper. External services remain mocked.
async function submit(page: Page, body = input) {
  return page.evaluate(async (data) => {
    const modulePath = '/src/claims/create-claim.ts';
    const { createClaim } = await import(modulePath);
    try {
      return { result: await createClaim(data, 'fictional-claim-token') };
    } catch (error) {
      return {
        error: error instanceof Error ? error.name : 'Unknown error',
        message: error instanceof Error ? error.message : '',
      };
    }
  }, body);
}

for (const type of ['RETURN', 'WARRANTY']) {
  test(`POSTs a ${type} claim as JSON with its bearer token and parses the response`, async ({
    page,
    services,
  }) => {
    const claim = { ...fictionalCreatedClaim, type };
    services.createClaim = (route) =>
      route.fulfill({ status: 201, json: claim });
    await page.goto('/');
    expect(await submit(page, { ...input, type })).toEqual({
      result: { status: 'created', claim },
    });
    expect(services.claimCalls).toEqual([
      {
        body: { ...input, type },
        authorization: 'Bearer fictional-claim-token',
        contentType: 'application/json',
        method: 'POST',
        url: 'http://127.0.0.1:3002/api/claims',
      },
    ]);
  });
}

for (const [status, expected] of [
  [400, 'invalid'],
  [401, 'unauthenticated'],
  [403, 'forbidden'],
  [404, 'purchase_not_found'],
  [422, 'ineligible'],
] as const) {
  test(`maps ${status} to ${expected} without needing a JSON error body`, async ({
    page,
    services,
  }) => {
    services.createClaim = (route) =>
      route.fulfill({ status, body: 'not JSON' });
    await page.goto('/');
    expect(await submit(page)).toEqual({ result: { status: expected } });
    expect(services.claimCalls).toHaveLength(1);
  });
}

for (const status of [200, 204, 409, 429, 500, 503]) {
  test(`treats ${status} as an uncertain outcome without automatically retrying`, async ({
    page,
    services,
  }) => {
    services.createClaim = (route) => route.fulfill({ status });
    await page.goto('/');
    expect(await submit(page)).toEqual({
      error: 'Error',
      message:
        'Unable to confirm claim submission. Check whether it was saved before trying again.',
    });
    expect(services.claimCalls).toHaveLength(1);
  });
}

for (const { name, body } of [
  { name: 'null body', body: null },
  { name: 'missing fields', body: {} },
  {
    name: 'invalid claim UUID',
    body: { ...fictionalCreatedClaim, id: 'invalid' },
  },
  {
    name: 'invalid purchase UUID',
    body: { ...fictionalCreatedClaim, purchaseRecordId: 'invalid' },
  },
  {
    name: 'unsupported claim type',
    body: { ...fictionalCreatedClaim, type: 'REPAIR' },
  },
  {
    name: 'noninitial status',
    body: { ...fictionalCreatedClaim, status: 'RESOLVED' },
  },
  {
    name: 'noninitial version',
    body: { ...fictionalCreatedClaim, version: 2 },
  },
  { name: 'string version', body: { ...fictionalCreatedClaim, version: '1' } },
  {
    name: 'empty description',
    body: { ...fictionalCreatedClaim, description: '' },
  },
  {
    name: 'overlong description',
    body: { ...fictionalCreatedClaim, description: 'A'.repeat(2001) },
  },
  {
    name: 'invalid created timestamp',
    body: { ...fictionalCreatedClaim, createdAt: 'invalid' },
  },
  {
    name: 'date-only timestamp',
    body: { ...fictionalCreatedClaim, createdAt: '2026-12-03' },
  },
]) {
  test(`rejects a 201 response with ${name} without retrying`, async ({
    page,
    services,
  }) => {
    services.createClaim = (route) =>
      route.fulfill({ status: 201, json: body });
    await page.goto('/');
    expect(await submit(page)).toMatchObject({ error: 'ZodError' });
    expect(services.claimCalls).toHaveLength(1);
  });
}

for (const length of [1, 2000]) {
  test(`accepts the response description length boundary ${length}`, async ({
    page,
    services,
  }) => {
    const claim = { ...fictionalCreatedClaim, description: 'A'.repeat(length) };
    services.createClaim = (route) =>
      route.fulfill({ status: 201, json: claim });
    await page.goto('/');
    expect(await submit(page)).toEqual({
      result: { status: 'created', claim },
    });
  });
}

test('propagates invalid JSON in a success response without retrying', async ({
  page,
  services,
}) => {
  services.createClaim = (route) =>
    route.fulfill({ status: 201, contentType: 'application/json', body: '{' });
  await page.goto('/');
  expect(await submit(page)).toMatchObject({ error: 'SyntaxError' });
  expect(services.claimCalls).toHaveLength(1);
});

test('propagates network failure without retrying a potentially saved claim', async ({
  page,
  services,
}) => {
  services.createClaim = (route) => route.abort('failed');
  await page.goto('/');
  expect(await submit(page)).toMatchObject({ error: 'TypeError' });
  expect(services.claimCalls).toHaveLength(1);
});

test('rejects invalid API configuration before sending a claim', async ({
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
  expect(await submit(page)).toEqual({
    error: 'Error',
    message: 'Fictional invalid API configuration',
  });
  expect(services.claimCalls).toEqual([]);
});
