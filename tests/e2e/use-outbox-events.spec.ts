import { resolve } from 'node:path';
import { test, expect } from './helpers/auth-mock.js';

const pattern = '**/api/automation/events*';
const item = {
  id: '11111111-1111-4111-8111-111111111111',
  claimId: '22222222-2222-4222-8222-222222222222',
  eventType: 'claim.submitted',
  status: 'FAILED',
  attemptCount: 5,
  lastError: 'network',
  createdAt: '2026-12-14T04:00:00.000Z',
  nextAttemptAt: '2026-12-14T04:01:00.000Z',
  deliveredAt: null,
};
const list = { items: [item], total: 1, page: 1, pageSize: 20 };
const ready = JSON.stringify({ status: 'ready', data: list });
const failure = JSON.stringify({
  status: 'error',
  message: 'Unable to load automation events. Please try again.',
});
const deferredModule = `window.outboxCalls = [];
export function getOutboxEvents(query, token, signal) {
  return new Promise((resolve, reject) => window.outboxCalls.push({ query, token, signal, resolve, reject }));
}`;

test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/outbox-events-hook-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path.replace(/^\/+/, '')}`)};`,
    }),
  );
  await page.route(pattern, (route) => route.fulfill({ json: list }));
});

test('loads validated event data in Strict Mode', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByLabel('Automation event state')).toHaveText(ready);
});

test('preserves a successful empty list', async ({ page }) => {
  const data = { ...list, items: [], total: 0 };
  await page.route(pattern, (route) => route.fulfill({ json: data }));
  await page.goto('/');
  await expect(page.getByLabel('Automation event state')).toHaveText(
    JSON.stringify({ status: 'ready', data }),
  );
});

for (const [status, result] of [
  [400, 'invalid'],
  [401, 'unauthenticated'],
  [403, 'forbidden'],
] as const) {
  test(`preserves HTTP ${status} as ${result}`, async ({ page }) => {
    await page.route(pattern, (route) => route.fulfill({ status }));
    await page.goto('/');
    await expect(page.getByLabel('Automation event state')).toHaveText(
      JSON.stringify({ status: result }),
    );
  });
}

for (const mode of [
  'server',
  'network',
  'validation',
  'invalid JSON',
] as const) {
  test(`converts ${mode} failure into a controlled error`, async ({ page }) => {
    await page.route(pattern, (route) => {
      if (mode === 'network') return route.abort('failed');
      if (mode === 'server')
        return route.fulfill({
          status: 503,
          body: 'Fictional private error details',
        });
      if (mode === 'invalid JSON')
        return route.fulfill({ contentType: 'application/json', body: '{' });
      return route.fulfill({ json: {} });
    });
    await page.goto('/');
    await expect(page.getByLabel('Automation event state')).toHaveText(failure);
  });
}

test('hides previously loaded data after sign-out without another request', async ({
  page,
}) => {
  let calls = 0;
  await page.route(pattern, (route) => {
    calls++;
    return route.fulfill({ json: list });
  });
  await page.goto('/');
  await expect(page.getByLabel('Automation event state')).toHaveText(ready);
  const before = calls;
  await page.getByRole('button', { name: 'Clear token', exact: true }).click();
  await expect(page.getByLabel('Automation event state')).toHaveText(
    '{"status":"signed_out"}',
  );
  expect(calls).toBe(before);
});

test('does not refetch when only the query object identity changes', async ({
  page,
}) => {
  let calls = 0;
  await page.route(pattern, (route) => {
    calls++;
    return route.fulfill({ json: list });
  });
  await page.goto('/');
  await expect(page.getByLabel('Automation event state')).toHaveText(ready);
  const before = calls;
  await page.getByRole('button', { name: 'Same query', exact: true }).click();
  await expect(page.getByLabel('Automation event state')).toHaveText(ready);
  expect(calls).toBe(before);
});

test('refreshes a failed request and shows checking until it completes', async ({
  page,
}) => {
  await page.route(pattern, (route) => route.fulfill({ status: 503 }));
  await page.goto('/');
  await expect(page.getByLabel('Automation event state')).toHaveText(failure);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(pattern, async (route) => {
    await gate;
    await route.fulfill({ json: list });
  });
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByLabel('Automation event state')).toHaveText(
    '{"status":"checking"}',
  );
  release();
  await expect(page.getByLabel('Automation event state')).toHaveText(ready);
});

for (const button of [
  'Change token',
  'Next page',
  'Change page size',
  'Change status',
  'Refresh',
]) {
  for (const lateOutcome of ['success', 'failure']) {
    test(`ignores late ${lateOutcome} after ${button} even if the request ignores abort`, async ({
      page,
    }) => {
      await page.route('**/src/automation/get-outbox-events.ts*', (route) =>
        route.fulfill({
          contentType: 'application/javascript',
          body: deferredModule,
        }),
      );
      await page.goto('/');
      await expect(page.getByLabel('Automation event state')).toHaveText(
        '{"status":"checking"}',
      );
      const before = await page.evaluate(
        () =>
          (window as unknown as { outboxCalls: unknown[] }).outboxCalls.length,
      );
      await page.getByRole('button', { name: button, exact: true }).click();
      await expect
        .poll(() =>
          page.evaluate((before) => {
            const calls = (
              window as unknown as {
                outboxCalls: { signal: AbortSignal }[];
              }
            ).outboxCalls;
            return (
              calls.length > before &&
              calls.slice(0, -1).every((call) => call.signal.aborted) &&
              !calls.at(-1)!.signal.aborted
            );
          }, before),
        )
        .toBe(true);
      const data = {
        ...list,
        page: button === 'Next page' ? 2 : 1,
        pageSize: button === 'Change page size' ? 5 : 20,
        items: [
          {
            ...item,
            status: button === 'Change status' ? 'PENDING' : 'FAILED',
          },
        ],
      };
      await page.evaluate(
        ({ data, button, lateOutcome }) => {
          type Call = {
            query: { page: number; pageSize: number; status?: string };
            token: string;
            signal: AbortSignal;
            resolve: (value: unknown) => void;
            reject: (error: Error) => void;
          };
          const calls = (window as unknown as { outboxCalls: Call[] })
            .outboxCalls;
          const current = calls.at(-1)!;
          if (current.signal.aborted)
            throw new Error('Current request was aborted');
          if (
            current.query.page !== data.page ||
            current.query.pageSize !== data.pageSize ||
            current.query.status !== data.items[0].status
          )
            throw new Error('Updated query was not forwarded');
          if (
            current.token !==
            (button === 'Change token'
              ? 'fictional-new-token'
              : 'fictional-outbox-token')
          )
            throw new Error('Updated token was not forwarded');
          current.resolve({ status: 'ready', data });
          for (const old of calls.slice(0, -1)) {
            if (!old.signal.aborted)
              throw new Error('Obsolete request was not aborted');
            if (lateOutcome === 'failure')
              old.reject(new Error('Fictional obsolete failure'));
            else old.resolve({ status: 'forbidden' });
          }
        },
        { data, button, lateOutcome },
      );
      await expect(page.getByLabel('Automation event state')).toHaveText(
        JSON.stringify({ status: 'ready', data }),
      );
    });
  }
}

test('ignores late responses after sign-out and aborts the pending requests', async ({
  page,
}) => {
  await page.route('**/src/automation/get-outbox-events.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: deferredModule,
    }),
  );
  await page.goto('/');
  await expect(page.getByLabel('Automation event state')).toHaveText(
    '{"status":"checking"}',
  );
  await page.getByRole('button', { name: 'Clear token', exact: true }).click();
  await expect(page.getByLabel('Automation event state')).toHaveText(
    '{"status":"signed_out"}',
  );
  await expect
    .poll(() =>
      page.evaluate(() => {
        const calls = (
          window as unknown as {
            outboxCalls: { signal: AbortSignal }[];
          }
        ).outboxCalls;
        return calls.length > 0 && calls.every((call) => call.signal.aborted);
      }),
    )
    .toBe(true);
  await page.evaluate((data) => {
    type Call = { signal: AbortSignal; resolve: (value: unknown) => void };
    for (const call of (window as unknown as { outboxCalls: Call[] })
      .outboxCalls) {
      if (!call.signal.aborted)
        throw new Error('Signed-out request was not aborted');
      call.resolve({ status: 'ready', data });
    }
  }, list);
  await expect(page.getByLabel('Automation event state')).toHaveText(
    '{"status":"signed_out"}',
  );
});

test('aborts pending requests and handles their late failures on unmount', async ({
  page,
}) => {
  await page.route('**/src/automation/get-outbox-events.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: deferredModule,
    }),
  );
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto('/');
  await expect(page.getByLabel('Automation event state')).toHaveText(
    '{"status":"checking"}',
  );
  await page.getByRole('button', { name: 'Unmount', exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const calls = (
          window as unknown as {
            outboxCalls: { signal: AbortSignal }[];
          }
        ).outboxCalls;
        return calls.length > 0 && calls.every((call) => call.signal.aborted);
      }),
    )
    .toBe(true);
  await page.evaluate(() => {
    type Call = { signal: AbortSignal; reject: (error: Error) => void };
    for (const call of (window as unknown as { outboxCalls: Call[] })
      .outboxCalls) {
      if (!call.signal.aborted)
        throw new Error('Unmounted request was not aborted');
      call.reject(new Error('Fictional late failure after unmount'));
    }
  });
  await expect(page.getByLabel('Automation event state')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
