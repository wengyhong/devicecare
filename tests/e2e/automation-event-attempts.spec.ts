import type { Page } from '@playwright/test';
import {
  test,
  expect,
  signIn,
  fictionalStaff,
  fictionalClaimDetails,
} from './helpers/auth-mock.js';

const eventId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const otherId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const endpoint = 'http://127.0.0.1:3002/api/automation/events/*/attempts';
const event = {
  id: eventId,
  claimId: fictionalClaimDetails.id,
  eventType: 'claim.submitted',
  status: 'FAILED',
  attemptCount: 25,
  lastError: 'network',
  createdAt: '2026-12-14T04:00:00.000Z',
  nextAttemptAt: '2026-12-14T04:01:00.000Z',
  deliveredAt: null,
};
const attempt = {
  id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  attemptNumber: 25,
  status: 'FAILED',
  startedAt: '2026-12-14T04:00:00.000Z',
  finishedAt: '2026-12-14T04:00:01.000Z',
  httpStatus: 503,
  error: 'http_error',
};
const data = { eventId, total: 25, items: [attempt] };
const panel = (page: Page) =>
  page.getByRole('region', { name: 'Delivery attempts', exact: true });
const events = (page: Page) =>
  page.getByRole('region', { name: 'Automation events', exact: true });

test.beforeEach(async ({ services, page }) => {
  services.staff = (route) =>
    route.fulfill({ json: { ...fictionalStaff, role: 'ADMIN' } });
  services.getOutboxEvents = (route) =>
    route.fulfill({
      json: {
        items: [event, { ...event, id: otherId }],
        total: 2,
        page: 1,
        pageSize: 20,
      },
    });
  await page.route(endpoint, (route) =>
    route.fulfill({
      json: {
        ...data,
        eventId: route.request().url().includes(otherId) ? otherId : eventId,
      },
    }),
  );
});

async function open(page: Page) {
  await signIn(page, '/automation/events');
  await events(page)
    .getByRole('button', { name: eventId, exact: true })
    .click();
}

test('fetches only after selection, with the current token, and displays safe local-time history', async ({
  page,
  services,
}) => {
  const calls: { url: string; token?: string }[] = [];
  await page.route(endpoint, (route) => {
    calls.push({
      url: route.request().url(),
      token: route.request().headers().authorization,
    });
    return route.fulfill({ json: data });
  });
  await signIn(page, '/automation/events');
  await expect(events(page).getByRole('table')).toBeVisible();
  expect(calls).toEqual([]);
  await events(page)
    .getByRole('button', { name: eventId, exact: true })
    .click();
  await expect(panel(page).getByRole('table')).toBeVisible();
  await expect(panel(page)).toContainText(
    'Showing 1 most recent attempts of 25 total.',
  );
  await expect(panel(page).getByRole('row').nth(1)).toContainText('Failed');
  await expect(panel(page)).toContainText('503');
  await expect(panel(page)).toContainText('http_error');
  await expect(panel(page).locator('time').first()).toHaveAttribute(
    'datetime',
    attempt.startedAt,
  );
  expect(calls.length).toBeGreaterThan(0);
  for (const call of calls) {
    expect(call.url).toBe(
      `http://127.0.0.1:3002/api/automation/events/${eventId}/attempts`,
    );
    expect(call.token).toBe(`Bearer ${services.session.access_token}`);
  }
});

for (const [status, message] of [
  [400, 'The automation event ID is invalid.'],
  [
    401,
    'Your session could not be verified. Please sign out and sign in again.',
  ],
  [403, 'Admin access is required to view delivery attempts.'],
  [404, 'Automation event not found.'],
  [503, 'Unable to load delivery attempts. Please try again.'],
] as const) {
  test(`shows the appropriate error for HTTP ${status} and supports refresh recovery`, async ({
    page,
  }) => {
    let fail = true;
    await page.route(endpoint, (route) =>
      fail ? route.fulfill({ status }) : route.fulfill({ json: data }),
    );
    await open(page);
    await expect(panel(page).getByRole('alert')).toHaveText(message);
    await expect(events(page).getByRole('table').first()).toBeVisible();
    fail = false;
    await panel(page).getByRole('button', { name: 'Refresh attempts' }).click();
    await expect(panel(page).getByRole('table')).toBeVisible();
  });
}

test('shows empty history and nullable in-progress fields', async ({
  page,
}) => {
  let active = false;
  await page.route(endpoint, (route) =>
    route.fulfill({
      json: active
        ? {
            ...data,
            items: [
              {
                ...attempt,
                status: 'STARTED',
                finishedAt: null,
                httpStatus: null,
                error: null,
              },
            ],
          }
        : { eventId, total: 0, items: [] },
    }),
  );
  await open(page);
  await expect(panel(page).getByRole('status')).toHaveText(
    'No delivery attempts yet.',
  );
  active = true;
  await panel(page).getByRole('button', { name: 'Refresh attempts' }).click();
  await expect(panel(page)).toContainText('Started');
  await expect(panel(page)).toContainText('In progress');
  await expect(
    panel(page).getByRole('cell', { name: 'None', exact: true }),
  ).toHaveCount(2);
});

test('refreshes open attempts when the event list is refreshed', async ({
  page,
}) => {
  let calls = 0;
  await page.route(endpoint, (route) => {
    calls++;
    return route.fulfill({ json: data });
  });
  await open(page);
  await expect(panel(page).getByRole('table')).toBeVisible();
  const previous = calls;
  await events(page).getByRole('button', { name: 'Refresh events' }).click();
  await expect.poll(() => calls).toBeGreaterThan(previous);
  await expect(panel(page).getByRole('table')).toBeVisible();
});

test('switches events without retaining the previous attempt data', async ({
  page,
}) => {
  await open(page);
  await expect(panel(page).getByRole('table')).toBeVisible();
  await page.route(endpoint, (route) =>
    route.fulfill({ json: { eventId: otherId, total: 0, items: [] } }),
  );
  await events(page)
    .getByRole('button', { name: otherId, exact: true })
    .click();
  await expect(panel(page)).toContainText(`Event: ${otherId}`);
  await expect(panel(page).getByRole('status')).toHaveText(
    'No delivery attempts yet.',
  );
  await expect(
    panel(page).getByText('http_error', { exact: true }),
  ).toHaveCount(0);
});

test('closes and reopens history and removes it on sign-out', async ({
  page,
}) => {
  await open(page);
  await expect(panel(page).getByRole('table')).toBeVisible();
  await panel(page).getByRole('button', { name: 'Close attempts' }).click();
  await expect(panel(page)).toHaveCount(0);
  await events(page)
    .getByRole('button', { name: eventId, exact: true })
    .focus();
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('table')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(panel(page)).toHaveCount(0);
});

test('escapes error text and keeps the table contained on mobile', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await page.route(endpoint, (route) =>
    route.fulfill({
      json: {
        ...data,
        items: [{ ...attempt, error: '<img src=x onerror=alert(1)>' }],
      },
    }),
  );
  await open(page);
  await expect(
    panel(page).getByRole('cell', {
      name: '<img src=x onerror=alert(1)>',
      exact: true,
    }),
  ).toBeVisible();
  await expect(panel(page).locator('img')).toHaveCount(0);
  expect(
    await panel(page).evaluate(
      (element) => element.getBoundingClientRect().right <= window.innerWidth,
    ),
  ).toBe(true);
});

test('rejects malformed successful responses without rendering their contents', async ({
  page,
}) => {
  await page.route(endpoint, (route) =>
    route.fulfill({
      json: { eventId, total: 1, items: [{ ...attempt, status: 'UNTRUSTED' }] },
    }),
  );
  await open(page);
  await expect(panel(page).getByRole('alert')).toHaveText(
    'Unable to load delivery attempts. Please try again.',
  );
  await expect(panel(page).getByRole('table')).toHaveCount(0);
});

test('allows closing during loading and ignores the late response after selecting another event', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(endpoint, async (route) => {
    if (route.request().url().includes(eventId)) await gate;
    await route
      .fulfill({
        json: route.request().url().includes(eventId)
          ? data
          : { eventId: otherId, total: 0, items: [] },
      })
      .catch(() => {});
  });
  await open(page);
  await expect(panel(page).getByRole('status')).toHaveText(
    'Loading delivery attempts...',
  );
  await expect(
    panel(page).getByRole('button', { name: 'Refresh attempts' }),
  ).toBeDisabled();
  await panel(page).getByRole('button', { name: 'Close attempts' }).click();
  await expect(panel(page)).toHaveCount(0);
  await events(page)
    .getByRole('button', { name: otherId, exact: true })
    .click();
  await expect(panel(page).getByRole('status')).toHaveText(
    'No delivery attempts yet.',
  );
  release();
  await expect(panel(page)).toContainText(`Event: ${otherId}`);
  await expect(panel(page).getByRole('table')).toHaveCount(0);
});
