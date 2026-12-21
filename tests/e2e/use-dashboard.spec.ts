import { resolve } from 'node:path';
import { test, expect } from './helpers/auth-mock.js';

const pattern = '**/api/dashboard';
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
const ready = JSON.stringify({ status: 'ready', data: summary });
const failure = JSON.stringify({
  status: 'error',
  message: 'Unable to load dashboard. Please try again.',
});

test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/dashboard-hook-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path.replace(/^\/+/, '')}`)};`,
    }),
  );
  await page.route(pattern, (route) => route.fulfill({ json: summary }));
});

test('loads a validated empty summary in Strict Mode', async ({ page }) => {
  const harnessUrls: string[] = [];
  const duplicateRootErrors: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/fixtures/dashboard-hook-harness.tsx'))
      harnessUrls.push(request.url());
  });
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().includes('createRoot'))
      duplicateRootErrors.push(message.text());
  });
  await page.goto('/');
  await expect(page.getByLabel('Dashboard state')).toHaveText(ready);
  // A noncanonical /@fs// path makes Vite evaluate this entry point twice on
  // Linux. Strict Mode may repeat effects, but the root module must load once.
  expect(harnessUrls).toHaveLength(1);
  expect(new URL(harnessUrls[0]).pathname).not.toContain('/@fs//');
  expect(duplicateRootErrors).toEqual([]);
});

for (const [status, expected] of [
  [401, 'unauthenticated'],
  [403, 'forbidden'],
] as const) {
  test(`preserves ${status} as ${expected}`, async ({ page }) => {
    await page.route(pattern, (route) => route.fulfill({ status }));
    await page.goto('/');
    await expect(page.getByLabel('Dashboard state')).toHaveText(
      JSON.stringify({ status: expected }),
    );
  });
}

for (const mode of ['server', 'network', 'validation'] as const) {
  test(`converts ${mode} failure into a useful error`, async ({ page }) => {
    await page.route(pattern, (route) => {
      if (mode === 'network') return route.abort('failed');
      if (mode === 'server') return route.fulfill({ status: 503 });
      return route.fulfill({ json: {} });
    });
    await page.goto('/');
    await expect(page.getByLabel('Dashboard state')).toHaveText(failure);
  });
}

test('hides the previous summary after sign-out without another request', async ({
  page,
}) => {
  let calls = 0;
  await page.route(pattern, (route) => {
    calls++;
    return route.fulfill({ json: summary });
  });
  await page.goto('/');
  await expect(page.getByLabel('Dashboard state')).toHaveText(ready);
  const before = calls;
  await page.getByRole('button', { name: 'Clear token' }).click();
  await expect(page.getByLabel('Dashboard state')).toHaveText(
    '{"status":"signed_out"}',
  );
  expect(calls).toBe(before);
});

test('retries a failed request and shows checking until the refresh completes', async ({
  page,
}) => {
  await page.route(pattern, (route) => route.fulfill({ status: 503 }));
  await page.goto('/');
  await expect(page.getByLabel('Dashboard state')).toHaveText(failure);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(pattern, async (route) => {
    await gate;
    await route.fulfill({ json: summary });
  });
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByLabel('Dashboard state')).toHaveText(
    '{"status":"checking"}',
  );
  release();
  await expect(page.getByLabel('Dashboard state')).toHaveText(ready);
});

for (const button of ['Change token', 'Refresh']) {
  for (const lateOutcome of ['success', 'failure']) {
    test(`ignores late ${lateOutcome} after ${button} even if the request ignores abort`, async ({
      page,
    }) => {
      await page.route('**/src/dashboard/get-dashboard.ts*', (route) =>
        route.fulfill({
          contentType: 'application/javascript',
          body: `window.dashboardCalls = []; export function getDashboard(token, signal) { return new Promise((resolve, reject) => window.dashboardCalls.push({ token, signal, resolve, reject })); }`,
        }),
      );
      await page.goto('/');
      await expect(page.getByLabel('Dashboard state')).toHaveText(
        '{"status":"checking"}',
      );
      const before = await page.evaluate(
        () =>
          (window as unknown as { dashboardCalls: unknown[] }).dashboardCalls
            .length,
      );
      await page.getByRole('button', { name: button, exact: true }).click();
      await expect
        .poll(() =>
          page.evaluate((before) => {
            const calls = (
              window as unknown as {
                dashboardCalls: { signal: AbortSignal }[];
              }
            ).dashboardCalls;
            return (
              calls.length > before &&
              calls.slice(0, -1).every((call) => call.signal.aborted) &&
              !calls.at(-1)!.signal.aborted
            );
          }, before),
        )
        .toBe(true);
      await page.evaluate(
        ({ summary, lateOutcome, button }) => {
          type Call = {
            token: string;
            signal: AbortSignal;
            resolve: (value: unknown) => void;
            reject: (error: Error) => void;
          };
          const calls = (window as unknown as { dashboardCalls: Call[] })
            .dashboardCalls;
          const current = calls.at(-1)!;
          if (current.signal.aborted)
            throw new Error('Current request unexpectedly aborted');
          if (
            button === 'Change token' &&
            current.token !== 'fictional-new-token'
          )
            throw new Error('New token not forwarded');
          current.resolve({ status: 'ready', data: summary });
          for (const old of calls.slice(0, -1)) {
            if (!old.signal.aborted)
              throw new Error('Obsolete request was not aborted');
            if (lateOutcome === 'failure')
              old.reject(new Error('Fictional stale failure'));
            else old.resolve({ status: 'forbidden' });
          }
        },
        { summary, lateOutcome, button },
      );
      await expect(page.getByLabel('Dashboard state')).toHaveText(ready);
    });
  }
}

test('aborts the pending request when unmounted', async ({ page }) => {
  await page.route('**/src/dashboard/get-dashboard.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `window.dashboardSignals = []; export function getDashboard(token, signal) { window.dashboardSignals.push(signal); return new Promise(() => {}); }`,
    }),
  );
  await page.goto('/');
  await expect(page.getByLabel('Dashboard state')).toHaveText(
    '{"status":"checking"}',
  );
  await page.getByRole('button', { name: 'Unmount' }).click();
  await expect(page.getByLabel('Dashboard state')).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() =>
        (
          window as unknown as { dashboardSignals: AbortSignal[] }
        ).dashboardSignals.every((signal) => signal.aborted),
      ),
    )
    .toBe(true);
});
