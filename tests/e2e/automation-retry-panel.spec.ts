import type { Page } from '@playwright/test';
import {
  test,
  expect,
  signIn,
  fictionalStaff,
  fictionalClaimDetails,
} from './helpers/auth-mock.js';

const eventId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const endpoint = `http://127.0.0.1:3002/api/automation/events/${eventId}/retry`;
const event = {
  id: eventId,
  claimId: fictionalClaimDetails.id,
  eventType: 'claim.submitted',
  status: 'FAILED',
  attemptCount: 5,
  lastError: 'network',
  createdAt: '2026-12-14T04:00:00.000Z',
  nextAttemptAt: '2026-12-14T04:01:00.000Z',
  deliveredAt: null,
};
const panel = (page: Page) =>
  page.getByRole('region', { name: 'Automation events', exact: true });
const confirmation = (page: Page) =>
  page.getByRole('status', { name: 'Retry confirmation' });

test.beforeEach(async ({ services }) => {
  services.staff = (route) =>
    route.fulfill({ json: { ...fictionalStaff, role: 'ADMIN' } });
  services.getOutboxEvents = (route) =>
    route.fulfill({
      json: { items: [event], total: 1, page: 1, pageSize: 20 },
    });
});

test('refreshes the failed list and open history after requeue while retaining confirmation', async ({
  page,
  services,
}) => {
  let requeued = false;
  let attemptReads = 0;
  const posts: { token?: string; body: unknown }[] = [];
  services.getOutboxEvents = (route) =>
    route.fulfill({
      json: {
        items: requeued ? [] : [event],
        total: requeued ? 0 : 1,
        page: 1,
        pageSize: 20,
      },
    });
  await page.route(
    `http://127.0.0.1:3002/api/automation/events/${eventId}/attempts`,
    (route) => {
      attemptReads++;
      return route.fulfill({ json: { eventId, total: 5, items: [] } });
    },
  );
  await page.route(endpoint, (route) => {
    posts.push({
      token: route.request().headers().authorization,
      body: route.request().postDataJSON(),
    });
    requeued = true;
    return route.fulfill({
      json: { eventId, status: 'PENDING', attemptCount: 5, attemptLimit: 6 },
    });
  });
  await signIn(page, '/automation/events');
  await panel(page).getByRole('button', { name: eventId, exact: true }).click();
  await expect(
    page.getByRole('region', { name: 'Delivery attempts', exact: true }),
  ).toContainText('No delivery attempts yet.');
  const previousReads = attemptReads;
  await panel(page)
    .getByRole('button', { name: 'Retry event', exact: true })
    .click();
  await expect(confirmation(page)).toHaveText(
    'Event requeued. Delivery will be attempted by the worker.',
  );
  await expect(
    panel(page).getByText('No automation events found.', { exact: true }),
  ).toBeVisible();
  await expect(
    panel(page).getByRole('button', { name: 'Retry event', exact: true }),
  ).toHaveCount(0);
  await expect.poll(() => attemptReads).toBeGreaterThan(previousReads);
  expect(posts).toEqual([
    {
      token: `Bearer ${services.session.access_token}`,
      body: { expectedAttemptCount: 5 },
    },
  ]);
});

test('remounts a blocked retry with the refreshed count', async ({
  page,
  services,
}) => {
  let count = 5;
  services.getOutboxEvents = (route) =>
    route.fulfill({
      json: {
        items: [{ ...event, attemptCount: count }],
        total: 1,
        page: 1,
        pageSize: 20,
      },
    });
  const counts: number[] = [];
  await page.route(endpoint, (route) => {
    counts.push(route.request().postDataJSON().expectedAttemptCount);
    return route.fulfill({ status: 409 });
  });
  await signIn(page, '/automation/events');
  await panel(page)
    .getByRole('button', { name: 'Retry event', exact: true })
    .click();
  await expect(panel(page).getByRole('alert')).toContainText(
    'The event has changed',
  );
  await expect(confirmation(page)).toHaveCount(0);
  count = 6;
  await panel(page).getByRole('button', { name: 'Refresh events' }).click();
  await expect(
    panel(page).getByRole('button', { name: 'Retry event', exact: true }),
  ).toBeEnabled();
  await panel(page)
    .getByRole('button', { name: 'Retry event', exact: true })
    .click();
  await expect(panel(page).getByRole('alert')).toBeVisible();
  expect(counts).toEqual([5, 6]);
});

for (const status of ['PENDING', 'PROCESSING', 'DELIVERED']) {
  test(`does not mount retry buttons for ${status} events`, async ({
    page,
    services,
  }) => {
    services.getOutboxEvents = (route) =>
      route.fulfill({
        json: {
          items: [{ ...event, status }],
          total: 1,
          page: 1,
          pageSize: 20,
        },
      });
    await signIn(page, '/automation/events');
    await panel(page)
      .getByLabel('Event status', { exact: true })
      .selectOption(status);
    await expect(panel(page).getByRole('table')).toBeVisible();
    await expect(
      panel(page).getByRole('button', { name: 'Retry event', exact: true }),
    ).toHaveCount(0);
  });
}

test('keeps requeue confirmation when reloading the list fails', async ({
  page,
  services,
}) => {
  await page.route(endpoint, (route) => {
    services.getOutboxEvents = (nextRoute) =>
      nextRoute.fulfill({ status: 503 });
    return route.fulfill({
      json: { eventId, status: 'PENDING', attemptCount: 5, attemptLimit: 6 },
    });
  });
  await signIn(page, '/automation/events');
  await panel(page)
    .getByRole('button', { name: 'Retry event', exact: true })
    .click();
  await expect(confirmation(page)).toBeVisible();
  await expect(panel(page).getByRole('alert')).toHaveText(
    'Unable to load automation events. Please try again.',
  );
});
