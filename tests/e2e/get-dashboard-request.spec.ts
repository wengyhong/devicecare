import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const endpoint = 'http://127.0.0.1:3002/api/dashboard';
const summary = {
  generatedAt: '2026-12-09T12:00:00.000Z',
  assessmentSlaHours: 48,
  openClaims: 0,
  claimsByStatus: {
    SUBMITTED: 0,
    ASSESSMENT: 0,
    DECISION_PENDING: 0,
    ACTION_IN_PROGRESS: 0,
    RESOLVED: 0,
  },
  claimsByStore: [],
  overdueAssessments: 0,
  averageResolutionHours: null,
  workQueue: { total: 0, items: [] },
};

async function fetchDashboard(page: Page, abort = false) {
  return page.evaluate(async (abort) => {
    const path = '/src/dashboard/get-dashboard.ts';
    const { getDashboard } = await import(path);
    const controller = new AbortController();
    if (abort) controller.abort();
    try {
      return {
        result: await getDashboard(
          'fictional-dashboard-token',
          controller.signal,
        ),
      };
    } catch (error) {
      return {
        error: error instanceof Error ? error.name : 'Unknown error',
        message: error instanceof Error ? error.message : '',
      };
    }
  }, abort);
}

test('sends a GET with the bearer token and validates the successful response', async ({
  page,
}) => {
  const calls: Array<{ method: string; authorization?: string }> = [];
  await page.route(endpoint, async (route) => {
    calls.push({
      method: route.request().method(),
      authorization: route.request().headers().authorization,
    });
    await route.fulfill({ json: summary });
  });
  await page.goto('/');
  expect(await fetchDashboard(page)).toEqual({
    result: { status: 'ready', data: summary },
  });
  expect(calls).toEqual([
    { method: 'GET', authorization: 'Bearer fictional-dashboard-token' },
  ]);
});

for (const [status, result] of [
  [401, 'unauthenticated'],
  [403, 'forbidden'],
] as const) {
  test(`maps ${status} without parsing the error body`, async ({ page }) => {
    await page.route(endpoint, (route) =>
      route.fulfill({ status, body: 'not JSON' }),
    );
    await page.goto('/');
    expect(await fetchDashboard(page)).toEqual({ result: { status: result } });
  });
}

for (const status of [201, 400, 404, 429, 500, 503]) {
  test(`rejects unexpected status ${status} without retrying`, async ({
    page,
  }) => {
    let calls = 0;
    await page.route(endpoint, (route) => {
      calls++;
      return route.fulfill({ status, body: 'not JSON' });
    });
    await page.goto('/');
    expect(await fetchDashboard(page)).toEqual({
      error: 'Error',
      message: 'Unable to load dashboard. Please try again.',
    });
    expect(calls).toBe(1);
  });
}

test('propagates schema validation failures', async ({ page }) => {
  await page.route(endpoint, (route) =>
    route.fulfill({ json: { ...summary, claimsByStatus: {} } }),
  );
  await page.goto('/');
  expect(await fetchDashboard(page)).toMatchObject({ error: 'ZodError' });
});

test('propagates invalid JSON in a successful response', async ({ page }) => {
  await page.route(endpoint, (route) =>
    route.fulfill({ contentType: 'application/json', body: '{' }),
  );
  await page.goto('/');
  expect(await fetchDashboard(page)).toMatchObject({ error: 'SyntaxError' });
});

test('propagates a network failure without retrying', async ({ page }) => {
  let calls = 0;
  await page.route(endpoint, (route) => {
    calls++;
    return route.abort('failed');
  });
  await page.goto('/');
  expect(await fetchDashboard(page)).toMatchObject({ error: 'TypeError' });
  expect(calls).toBe(1);
});

test('forwards an already aborted signal without sending a request', async ({
  page,
}) => {
  let calls = 0;
  await page.route(endpoint, (route) => {
    calls++;
    return route.fulfill({ json: summary });
  });
  await page.goto('/');
  expect(await fetchDashboard(page, true)).toMatchObject({
    error: 'AbortError',
  });
  expect(calls).toBe(0);
});

test('rejects invalid API configuration before making a request', async ({
  page,
}) => {
  let calls = 0;
  await page.route('**/src/config.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `export const apiConfiguration = { valid: false, message: 'Fictional invalid API configuration' }; export const authConfiguration = { valid: false, message: 'Fictional disabled Auth configuration' };`,
    }),
  );
  await page.route(endpoint, (route) => {
    calls++;
    return route.fulfill({ json: summary });
  });
  await page.goto('/');
  expect(await fetchDashboard(page)).toEqual({
    error: 'Error',
    message: 'Fictional invalid API configuration',
  });
  expect(calls).toBe(0);
});
