import { resolve } from 'node:path';
import { test, expect } from './helpers/auth-mock.js';

const endpoint =
  'http://127.0.0.1:3002/api/automation/events/11111111-1111-4111-8111-111111111111/retry';
const data = {
  eventId: '11111111-1111-4111-8111-111111111111',
  status: 'PENDING',
  attemptCount: 5,
  attemptLimit: 6,
};
const uncertainMessage =
  'Unable to confirm the retry. Refresh the event before trying again.';

test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/retry-outbox-event-button-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path.replace(/^\/+/, '')}`)};`,
    }),
  );
  await page.route(endpoint, (route) => route.fulfill({ json: data }));
});

test('requests a retry, reports requeue rather than delivery, and calls back exactly once without submitting a form', async ({
  page,
}) => {
  const calls: { authorization?: string; body: unknown }[] = [];
  await page.route(endpoint, (route) => {
    calls.push({
      authorization: route.request().headers().authorization,
      body: route.request().postDataJSON(),
    });
    return route.fulfill({ json: data });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Retry event', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Event requeued.' }),
  ).toHaveText('Event requeued. Delivery will be attempted by the worker.');
  await expect(
    page.getByRole('button', { name: 'Retry event', exact: true }),
  ).toBeDisabled();
  await expect(page.getByLabel('Requeue callbacks')).toHaveText('1');
  await expect(page.getByLabel('Form submits')).toHaveText('0');
  expect(calls).toEqual([
    {
      authorization: 'Bearer fictional-retry-button-token',
      body: { expectedAttemptCount: 5 },
    },
  ]);
});

test('prevents duplicate clicks while pending', async ({ page }) => {
  let calls = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(endpoint, async (route) => {
    calls++;
    await gate;
    await route.fulfill({ json: data });
  });
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Retry event', exact: true })
    .evaluate((button) => {
      (button as HTMLButtonElement).click();
      (button as HTMLButtonElement).click();
    });
  await expect(
    page.getByRole('button', { name: 'Requesting retry...' }),
  ).toBeDisabled();
  await expect.poll(() => calls).toBe(1);
  release();
  await expect(page.getByLabel('Requeue callbacks')).toHaveText('1');
});

for (const [status, message] of [
  [400, 'The retry request is invalid. Refresh the event before trying again.'],
  [
    401,
    'Your session could not be verified. Please sign out and sign in again.',
  ],
  [403, 'Admin access is required to retry automation events.'],
  [404, 'Automation event not found. Refresh the event before trying again.'],
  [
    409,
    'The event has changed or is no longer eligible for retry. Refresh the event before trying again.',
  ],
  [500, uncertainMessage],
] as const) {
  test(`shows HTTP ${status} and blocks resubmission until refreshed data is mounted`, async ({
    page,
  }) => {
    await page.route(endpoint, (route) =>
      route.fulfill({ status, body: 'Fictional private details' }),
    );
    await page.goto('/');
    await page
      .getByRole('button', { name: 'Retry event', exact: true })
      .click();
    await expect(page.getByRole('alert')).toHaveText(message);
    await expect(
      page.getByRole('button', { name: 'Retry event', exact: true }),
    ).toBeDisabled();
    await expect(page.getByLabel('Requeue callbacks')).toHaveText('0');
    await page.getByRole('button', { name: 'Remount refreshed event' }).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Retry event', exact: true }),
    ).toBeEnabled();
  });
}

for (const failure of [
  'network',
  'invalid_json',
  'mismatched_acknowledgement',
]) {
  test(`handles ${failure} as uncertain without exposing details or repeating the request`, async ({
    page,
  }) => {
    let calls = 0;
    await page.route(endpoint, (route) => {
      calls++;
      if (failure === 'network') return route.abort('failed');
      if (failure === 'invalid_json')
        return route.fulfill({ contentType: 'application/json', body: '{' });
      return route.fulfill({
        json: { ...data, attemptCount: 6, attemptLimit: 7 },
      });
    });
    await page.goto('/');
    await page
      .getByRole('button', { name: 'Retry event', exact: true })
      .click();
    await expect(page.getByRole('alert')).toHaveText(uncertainMessage);
    await expect(
      page.getByRole('button', { name: 'Retry event', exact: true }),
    ).toBeDisabled();
    await expect(page.getByLabel('Requeue callbacks')).toHaveText('0');
    expect(calls).toBe(1);
  });
}

for (const success of [true, false]) {
  test(`ignores late ${success ? 'success' : 'failure'} after unmount`, async ({
    page,
  }) => {
    let release!: () => void;
    let finished!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const done = new Promise<void>((resolve) => {
      finished = resolve;
    });
    await page.route(endpoint, async (route) => {
      await gate;
      await route
        .fulfill(success ? { json: data } : { status: 500 })
        .catch(() => {});
      finished();
    });
    await page.goto('/');
    await page
      .getByRole('button', { name: 'Retry event', exact: true })
      .click();
    await expect(
      page.getByRole('button', { name: 'Requesting retry...' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Unmount retry' }).click();
    release();
    await done;
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByLabel('Requeue callbacks')).toHaveText('0');
  });
}

test('supports keyboard activation', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Retry event', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Requeue callbacks')).toHaveText('1');
});
