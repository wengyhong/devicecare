import type { Page } from '@playwright/test';
import {
  test,
  expect,
  signIn,
  authPanel,
  fictionalStaff,
  fictionalClaimDetails,
} from './helpers/auth-mock.js';

const item = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  claimId: fictionalClaimDetails.id,
  eventType: 'claim.submitted',
  status: 'FAILED',
  attemptCount: 5,
  lastError: 'network',
  createdAt: '2026-12-14T04:00:00.000Z',
  nextAttemptAt: '2026-12-14T04:01:00.000Z',
  deliveredAt: null,
};
const list = { items: [item], total: 1, page: 1, pageSize: 20 };

function panel(page: Page) {
  return page.getByRole('region', { name: 'Automation events', exact: true });
}

test.beforeEach(async ({ services }) => {
  services.staff = (route) =>
    route.fulfill({ json: { ...fictionalStaff, role: 'ADMIN' } });
  services.getOutboxEvents = (route) => route.fulfill({ json: list });
});

test('does not mount or fetch automation events while signed out', async ({
  page,
  services,
}) => {
  await page.goto('/');
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  expect(services.outboxEventListCalls).toEqual([]);
});

for (const role of ['STORE_STAFF', 'WAREHOUSE_STAFF', 'SUPPORT_STAFF']) {
  test(`does not mount or fetch automation events for ${role}`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role } });
    await signIn(page, '/automation/events');
    await expect(authPanel(page)).toContainText(`Role: ${role}`);
    await expect(page.getByRole('alert')).toHaveText(
      'Your staff role does not have access to this screen.',
    );
    await expect(panel(page)).toHaveCount(0);
    expect(services.outboxEventListCalls).toEqual([]);
  });
}

for (const status of [401, 403, 500]) {
  test(`does not request automation data if staff verification returns ${status}`, async ({
    page,
    services,
  }) => {
    services.staff = (route) => route.fulfill({ status });
    await signIn(page, '/automation/events');
    await expect(authPanel(page).getByRole('alert')).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
    expect(services.outboxEventListCalls).toEqual([]);
  });
}

test('loads the admin panel with the current session and failed-event defaults', async ({
  page,
  services,
}) => {
  await signIn(page, '/automation/events');
  await expect(authPanel(page)).toContainText('Role: ADMIN');
  await expect(panel(page).getByRole('table')).toBeVisible();
  await expect(
    panel(page).getByLabel('Event status', { exact: true }),
  ).toHaveValue('FAILED');
  await expect(panel(page).getByText(item.id, { exact: true })).toBeVisible();
  expect(services.outboxEventListCalls.length).toBeGreaterThan(0);
  for (const call of services.outboxEventListCalls) {
    expect(call.method).toBe('GET');
    expect(call.authorization).toBe(`Bearer ${services.session.access_token}`);
    expect([...new URL(call.url).searchParams.entries()]).toEqual([
      ['page', '1'],
      ['pageSize', '20'],
      ['status', 'FAILED'],
    ]);
  }
});

test('waits for verified admin access before mounting or requesting events', async ({
  page,
  services,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  services.staff = async (route) => {
    await gate;
    await route.fulfill({ json: { ...fictionalStaff, role: 'ADMIN' } });
  };
  await signIn(page, '/automation/events');
  await expect(authPanel(page)).toContainText('Checking staff access');
  await expect(panel(page)).toHaveCount(0);
  expect(services.outboxEventListCalls).toEqual([]);
  release();
  await expect(panel(page).getByRole('table')).toBeVisible();
});

test('opens the existing claim-details panel from an automation event', async ({
  page,
  services,
}) => {
  await signIn(page, '/automation/events');
  await panel(page)
    .getByRole('button', { name: item.claimId, exact: true })
    .click();
  const details = page.getByRole('region', {
    name: 'Claim details',
    exact: true,
  });
  await expect(details).toBeVisible();
  await expect(details).toContainText(
    fictionalClaimDetails.purchase.device.serialNumber,
  );
  expect(
    services.claimDetailCalls.some(
      (call) => new URL(call.url).pathname === `/api/claims/${item.claimId}`,
    ),
  ).toBe(true);
});

test('keeps claims and dashboard usable when the automation list fails', async ({
  page,
  services,
}) => {
  services.getOutboxEvents = (route) => route.fulfill({ status: 503 });
  await signIn(page, '/automation/events');
  await expect(panel(page).getByRole('alert')).toHaveText(
    'Unable to load automation events. Please try again.',
  );
  await page.getByRole('link', { name: 'Claims', exact: true }).click();
  await expect(
    page
      .getByRole('region', { name: 'Claims', exact: true })
      .getByRole('table'),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Overview', exact: true }).click();
  await expect(
    page
      .getByRole('region', { name: 'Operational dashboard', exact: true })
      .getByRole('heading', { name: 'Operational dashboard' }),
  ).toBeVisible();
});

test('removes the admin panel and its data after sign-out, then keeps it hidden for store staff', async ({
  page,
  services,
}) => {
  await signIn(page, '/automation/events');
  await expect(panel(page).getByRole('table')).toBeVisible();
  const before = services.outboxEventListCalls.length;
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByText(item.id, { exact: true })).toHaveCount(0);
  services.staff = (route) => route.fulfill({ json: fictionalStaff });
  await signIn(page, '/automation/events');
  await expect(authPanel(page)).toContainText('Role: STORE_STAFF');
  await expect(panel(page)).toHaveCount(0);
  expect(services.outboxEventListCalls).toHaveLength(before);
});
