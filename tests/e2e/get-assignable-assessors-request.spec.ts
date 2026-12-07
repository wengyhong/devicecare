import type { Page, Route } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const url = 'http://127.0.0.1:3002/api/claims/assignable-assessors';
const assessor = {
  id: '11111111-1111-4111-8111-111111111111',
  displayName: 'Fictional Warehouse Staff',
};

async function mockAssessors(
  page: Page,
  handler: (route: Route) => Promise<void> = (route) =>
    route.fulfill({ json: [assessor] }),
) {
  const calls: {
    url: string;
    method: string;
    authorization: string | undefined;
  }[] = [];
  await page.route(url, async (route) => {
    const request = route.request();
    calls.push({
      url: request.url(),
      method: request.method(),
      authorization: request.headers().authorization,
    });
    await handler(route);
  });
  return calls;
}

async function getAssessors(page: Page) {
  return page.evaluate(async () => {
    const modulePath = '/src/claims/get-assignable-assessors.ts';
    const { getAssignableAssessors } = await import(modulePath);
    try {
      return {
        result: await getAssignableAssessors('fictional-assessor-token'),
      };
    } catch (error) {
      return { error: error instanceof Error ? error.name : 'Unknown error' };
    }
  });
}

test('GETs eligible assessors with the bearer token and validates the response', async ({
  page,
}) => {
  const calls = await mockAssessors(page);
  await page.goto('/');
  expect(await getAssessors(page)).toEqual({
    result: { status: 'ready', data: [assessor] },
  });
  expect(calls).toEqual([
    { url, method: 'GET', authorization: 'Bearer fictional-assessor-token' },
  ]);
});

test('accepts an empty assessor directory', async ({ page }) => {
  await mockAssessors(page, (route) => route.fulfill({ json: [] }));
  await page.goto('/');
  expect(await getAssessors(page)).toEqual({
    result: { status: 'ready', data: [] },
  });
});

for (const [status, expected] of [
  [401, 'unauthenticated'],
  [403, 'forbidden'],
] as const) {
  test(`maps ${status} to ${expected} without parsing an error body`, async ({
    page,
  }) => {
    await mockAssessors(page, (route) =>
      route.fulfill({ status, body: 'not JSON' }),
    );
    await page.goto('/');
    expect(await getAssessors(page)).toEqual({ result: { status: expected } });
  });
}

for (const status of [201, 400, 404, 500, 503]) {
  test(`rejects unexpected status ${status} without retrying`, async ({
    page,
  }) => {
    const calls = await mockAssessors(page, (route) =>
      route.fulfill({ status }),
    );
    await page.goto('/');
    expect(await getAssessors(page)).toEqual({ error: 'Error' });
    expect(calls).toHaveLength(1);
  });
}

for (const { name, body } of [
  { name: 'non-array response', body: {} },
  { name: 'null entry', body: [null] },
  { name: 'invalid UUID', body: [{ ...assessor, id: 'invalid' }] },
  { name: 'missing UUID', body: [{ displayName: assessor.displayName }] },
  { name: 'missing name', body: [{ id: assessor.id }] },
  { name: 'empty name', body: [{ ...assessor, displayName: '' }] },
  {
    name: 'overlong name',
    body: [{ ...assessor, displayName: 'x'.repeat(101) }],
  },
  { name: 'non-string name', body: [{ ...assessor, displayName: 123 }] },
]) {
  test(`rejects ${name}`, async ({ page }) => {
    await mockAssessors(page, (route) => route.fulfill({ json: body }));
    await page.goto('/');
    expect(await getAssessors(page)).toEqual({ error: 'ZodError' });
  });
}

test('propagates malformed JSON', async ({ page }) => {
  await mockAssessors(page, (route) =>
    route.fulfill({ contentType: 'application/json', body: '{' }),
  );
  await page.goto('/');
  expect(await getAssessors(page)).toEqual({ error: 'SyntaxError' });
});

test('propagates network failures without retrying', async ({ page }) => {
  const calls = await mockAssessors(page, (route) => route.abort('failed'));
  await page.goto('/');
  expect(await getAssessors(page)).toEqual({ error: 'TypeError' });
  expect(calls).toHaveLength(1);
});

test('passes cancellation through without requesting assessors', async ({
  page,
}) => {
  const calls = await mockAssessors(page);
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const modulePath = '/src/claims/get-assignable-assessors.ts';
    const { getAssignableAssessors } = await import(modulePath);
    const controller = new AbortController();
    controller.abort();
    try {
      await getAssignableAssessors(
        'fictional-assessor-token',
        controller.signal,
      );
      return 'unexpected success';
    } catch (error) {
      return error instanceof Error ? error.name : 'Unknown error';
    }
  });
  expect(result).toBe('AbortError');
  expect(calls).toEqual([]);
});

test('rejects invalid API configuration before fetching', async ({ page }) => {
  const calls = await mockAssessors(page);
  await page.route('**/src/config.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `export const apiConfiguration = { valid: false, message: 'Fictional invalid API configuration' };
      export const authConfiguration = { valid: false, message: 'Fictional disabled Auth configuration' };`,
    }),
  );
  await page.goto('/');
  expect(await getAssessors(page)).toEqual({ error: 'Error' });
  expect(calls).toEqual([]);
});
