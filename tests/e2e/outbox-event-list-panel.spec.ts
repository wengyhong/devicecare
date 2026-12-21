import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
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
const list = { items: [item], total: 3, page: 1, pageSize: 20 };

function panel(page: Page) {
  return page.getByRole('region', { name: 'Automation events', exact: true });
}

function pagination(page: Page) {
  return panel(page).getByRole('navigation', {
    name: 'Automation event pagination',
  });
}

function pageData(pageNumber: number, status = 'FAILED', total = 21) {
  const start = (pageNumber - 1) * 20;
  return {
    items: Array.from(
      { length: Math.min(20, Math.max(0, total - start)) },
      (_, index) => ({
        ...item,
        id: `11111111-1111-4111-8111-${String(start + index + 1).padStart(12, '0')}`,
        status,
      }),
    ),
    total,
    page: pageNumber,
    pageSize: 20,
  };
}

for (const [status, label] of [
  ['FAILED', 'Failed'],
  ['PENDING', 'Pending'],
  ['PROCESSING', 'Processing'],
  ['DELIVERED', 'Delivered'],
] as const) {
  test(`filters by ${status} using a labelled control and page one`, async ({
    page,
  }) => {
    const calls: string[] = [];
    await page.route(pattern, (route) => {
      const url = new URL(route.request().url());
      calls.push(url.toString());
      const selected = url.searchParams.get('status') ?? 'FAILED';
      return route.fulfill({
        json: { ...list, items: [{ ...item, status: selected }] },
      });
    });
    await page.goto('/');
    await expect(panel(page).getByRole('table')).toBeVisible();
    await panel(page)
      .getByLabel('Event status', { exact: true })
      .selectOption(status);
    await expect(
      panel(page).getByRole('table').locator('tbody tr td').nth(3),
    ).toHaveText(label);
    const latest = new URL(calls.at(-1)!);
    expect([...latest.searchParams.entries()]).toEqual([
      ['page', '1'],
      ['pageSize', '20'],
      ['status', status],
    ]);
    await expect(page.getByLabel('Submission count')).toHaveText('0');
  });
}

test('keeps the selected filter when manually refreshing', async ({ page }) => {
  const statuses: string[] = [];
  await page.route(pattern, (route) => {
    const status = new URL(route.request().url()).searchParams.get('status')!;
    statuses.push(status);
    return route.fulfill({ json: { ...list, items: [{ ...item, status }] } });
  });
  await page.goto('/');
  await expect(panel(page).getByRole('table')).toBeVisible();
  await panel(page)
    .getByLabel('Event status', { exact: true })
    .selectOption('PROCESSING');
  await expect(
    panel(page).getByRole('table').locator('tbody tr td').nth(3),
  ).toHaveText('Processing');
  const before = statuses.length;
  await panel(page).getByRole('button', { name: 'Refresh events' }).click();
  await expect(panel(page).getByRole('table')).toBeVisible();
  expect(statuses).toHaveLength(before + 1);
  expect(statuses.at(-1)).toBe('PROCESSING');
  await expect(
    panel(page).getByLabel('Event status', { exact: true }),
  ).toHaveValue('PROCESSING');
});

test('shows an empty result for the selected filter', async ({ page }) => {
  await page.route(pattern, (route) => {
    const status = new URL(route.request().url()).searchParams.get('status');
    return route.fulfill({
      json: status === 'PENDING' ? { ...list, items: [], total: 0 } : list,
    });
  });
  await page.goto('/');
  await expect(panel(page).getByRole('table')).toBeVisible();
  await panel(page)
    .getByLabel('Event status', { exact: true })
    .selectOption('PENDING');
  await expect(
    panel(page)
      .getByRole('status')
      .filter({ hasText: 'No automation events found.' }),
  ).toHaveText('No automation events found.');
  await expect(
    panel(page).getByLabel('Event status', { exact: true }),
  ).toHaveValue('PENDING');
  await expect(panel(page).getByRole('table')).toHaveCount(0);
});

test('allows another filter change while loading and ignores the obsolete result', async ({
  page,
}) => {
  await page.goto('/');
  await expect(panel(page).getByRole('table')).toBeVisible();
  let release!: () => void;
  let entered!: () => void;
  let finished!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const completed = new Promise<void>((resolve) => {
    finished = resolve;
  });
  await page.route(pattern, async (route) => {
    const status = new URL(route.request().url()).searchParams.get('status')!;
    if (status === 'PENDING') {
      entered();
      await gate;
    }
    await route.fulfill({ json: { ...list, items: [{ ...item, status }] } });
    if (status === 'PENDING') finished();
  });
  await panel(page)
    .getByLabel('Event status', { exact: true })
    .selectOption('PENDING');
  await started;
  await expect(panel(page).getByRole('status')).toHaveText(
    'Loading automation events…',
  );
  await expect(panel(page).getByRole('table')).toHaveCount(0);
  await expect(
    panel(page).getByLabel('Event status', { exact: true }),
  ).toBeEnabled();
  await panel(page)
    .getByLabel('Event status', { exact: true })
    .selectOption('DELIVERED');
  await expect(
    panel(page).getByRole('table').locator('tbody tr td').nth(3),
  ).toHaveText('Delivered');
  release();
  await completed;
  await expect(
    panel(page).getByRole('table').locator('tbody tr td').nth(3),
  ).toHaveText('Delivered');
  await expect(
    panel(page).getByLabel('Event status', { exact: true }),
  ).toHaveValue('DELIVERED');
});

test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/outbox-event-list-panel-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path.replace(/^\/+/, '')}`)};`,
    }),
  );
  await page.route(pattern, (route) => route.fulfill({ json: list }));
});

test('loads failed events with the token, default query, heading and development notice', async ({
  page,
}) => {
  const calls: Array<{ url: string; authorization?: string }> = [];
  await page.route(pattern, (route) => {
    calls.push({
      url: route.request().url(),
      authorization: route.request().headers().authorization,
    });
    return route.fulfill({ json: list });
  });
  await page.goto('/');
  await expect(
    panel(page).getByRole('heading', { name: 'Automation events', level: 2 }),
  ).toBeVisible();
  await expect(panel(page).getByRole('table')).toBeVisible();
  await expect(panel(page)).toContainText(
    'Development notification previews only. No customer messages are sent.',
  );
  await expect(panel(page)).toContainText('Showing 1 of 3 events.');
  await expect(panel(page)).toHaveAttribute('aria-busy', 'false');
  await expect(
    panel(page).getByLabel('Event status', { exact: true }),
  ).toHaveValue('FAILED');
  await expect(panel(page).getByRole('option')).toHaveText([
    'Failed',
    'Pending',
    'Processing',
    'Delivered',
  ]);
  expect(calls.length).toBeGreaterThan(0);
  for (const call of calls) {
    expect(call.authorization).toBe('Bearer fictional-panel-token');
    expect([...new URL(call.url).searchParams.entries()]).toEqual([
      ['page', '1'],
      ['pageSize', '20'],
      ['status', 'FAILED'],
    ]);
  }
});

test('shows loading and disables refresh until the request finishes', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(pattern, async (route) => {
    await gate;
    await route.fulfill({ json: list });
  });
  await page.goto('/');
  await expect(panel(page).getByRole('status')).toHaveText(
    'Loading automation events…',
  );
  await expect(panel(page)).toHaveAttribute('aria-busy', 'true');
  await expect(
    pagination(page).getByRole('button', { name: 'Previous' }),
  ).toBeDisabled();
  await expect(
    pagination(page).getByRole('button', { name: 'Next' }),
  ).toBeDisabled();
  await expect(
    panel(page).getByLabel('Event status', { exact: true }),
  ).toBeEnabled();
  await expect(
    panel(page).getByRole('button', { name: 'Refresh events' }),
  ).toBeDisabled();
  await expect(panel(page).getByRole('table')).toHaveCount(0);
  release();
  await expect(panel(page).getByRole('table')).toBeVisible();
  await expect(
    panel(page).getByRole('button', { name: 'Refresh events' }),
  ).toBeEnabled();
});

test('shows an empty state instead of an empty table', async ({ page }) => {
  await page.route(pattern, (route) =>
    route.fulfill({ json: { ...list, items: [], total: 0 } }),
  );
  await page.goto('/');
  await expect(
    panel(page)
      .getByRole('status')
      .filter({ hasText: 'No automation events found.' }),
  ).toHaveText('No automation events found.');
  await expect(panel(page)).toContainText('Showing 0 of 0 events.');
  await expect(panel(page).getByRole('table')).toHaveCount(0);
});

for (const [status, message] of [
  [400, 'The automation event filters are invalid.'],
  [
    401,
    'Your session could not be verified. Please sign out and sign in again.',
  ],
  [403, 'Admin access is required to view automation events.'],
] as const) {
  test(`shows an accessible message for HTTP ${status}`, async ({ page }) => {
    await page.route(pattern, (route) => route.fulfill({ status }));
    await page.goto('/');
    await expect(panel(page).getByRole('alert')).toHaveText(message);
    await expect(
      pagination(page).getByRole('button', { name: 'Previous' }),
    ).toBeDisabled();
    await expect(
      pagination(page).getByRole('button', { name: 'Next' }),
    ).toBeDisabled();
    await expect(panel(page).getByRole('table')).toHaveCount(0);
    await expect(
      panel(page).getByRole('button', { name: 'Refresh events' }),
    ).toBeEnabled();
  });
}

for (const mode of ['server', 'invalid response']) {
  test(`shows a controlled error for ${mode}`, async ({ page }) => {
    await page.route(pattern, (route) =>
      mode === 'server'
        ? route.fulfill({ status: 503, body: 'Fictional private details' })
        : route.fulfill({ json: {} }),
    );
    await page.goto('/');
    await expect(panel(page).getByRole('alert')).toHaveText(
      'Unable to load automation events. Please try again.',
    );
    await expect(panel(page).getByRole('table')).toHaveCount(0);
  });
}

test('recovers from failure using refresh without submitting a surrounding form', async ({
  page,
}) => {
  let calls = 0;
  await page.route(pattern, (route) => {
    calls++;
    return route.fulfill({ status: 503 });
  });
  await page.goto('/');
  await expect(panel(page).getByRole('alert')).toBeVisible();
  const before = calls;
  await page.route(pattern, (route) => {
    calls++;
    return route.fulfill({ json: list });
  });
  await panel(page).getByRole('button', { name: 'Refresh events' }).click();
  await expect(panel(page).getByRole('table')).toBeVisible();
  await expect(panel(page).getByRole('alert')).toHaveCount(0);
  expect(calls).toBe(before + 1);
  await expect(page.getByLabel('Submission count')).toHaveText('0');
});

test('hides the old table during refresh and displays the refreshed empty result', async ({
  page,
}) => {
  await page.goto('/');
  await expect(panel(page).getByRole('table')).toBeVisible();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(pattern, async (route) => {
    await gate;
    await route.fulfill({ json: { ...list, items: [], total: 0 } });
  });
  await panel(page).getByRole('button', { name: 'Refresh events' }).click();
  await expect(panel(page).getByRole('status')).toHaveText(
    'Loading automation events…',
  );
  await expect(panel(page).getByRole('table')).toHaveCount(0);
  release();
  await expect(
    panel(page)
      .getByRole('status')
      .filter({ hasText: 'No automation events found.' }),
  ).toHaveText('No automation events found.');
});

test('renders nothing and sends no request with an empty token', async ({
  page,
}) => {
  let calls = 0;
  await page.route(pattern, (route) => {
    calls++;
    return route.fulfill({ json: list });
  });
  await page.goto('/?signed-out');
  await expect(panel(page)).toHaveCount(0);
  expect(calls).toBe(0);
});

test('removes loaded event data when the token is cleared', async ({
  page,
}) => {
  await page.goto('/');
  await expect(panel(page).getByRole('table')).toBeVisible();
  await page.getByRole('button', { name: 'Clear token', exact: true }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByText(item.id, { exact: true })).toHaveCount(0);
});

test('forwards claim selection without submitting the surrounding form', async ({
  page,
}) => {
  await page.goto('/');
  await panel(page)
    .getByRole('button', { name: item.claimId, exact: true })
    .click();
  await expect(page.getByLabel('Selected claim')).toHaveText(item.claimId);
  await expect(page.getByLabel('Submission count')).toHaveText('0');
});

test('keeps claim IDs as plain text when claim selection is omitted', async ({
  page,
}) => {
  await page.goto('/?plain');
  const table = panel(page).getByRole('table');
  await expect(table).toBeVisible();
  await expect(
    table.getByRole('button', { name: item.claimId, exact: true }),
  ).toHaveCount(0);
  await expect(
    table.getByRole('button', { name: item.id, exact: true }),
  ).toBeVisible();
  await expect(table.getByText(item.claimId, { exact: true })).toBeVisible();
});

test('keeps the panel within a small viewport while the table scrolls', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await page.goto('/');
  await expect(panel(page).getByRole('table')).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test('navigates forward and backward with the selected status and accurate page metadata', async ({
  page,
}) => {
  const calls: string[] = [];
  await page.route(pattern, (route) => {
    const url = new URL(route.request().url());
    calls.push(url.toString());
    return route.fulfill({
      json: pageData(
        Number(url.searchParams.get('page')),
        url.searchParams.get('status')!,
      ),
    });
  });
  await page.goto('/');
  await expect(
    panel(page).getByRole('status', { name: 'Automation event page' }),
  ).toHaveText('Page 1 · 21 matching events');
  await expect(
    pagination(page).getByRole('button', { name: 'Previous' }),
  ).toBeDisabled();
  await expect(
    pagination(page).getByRole('button', { name: 'Next' }),
  ).toBeEnabled();
  await pagination(page).getByRole('button', { name: 'Next' }).click();
  await expect(
    panel(page).getByRole('status', { name: 'Automation event page' }),
  ).toHaveText('Page 2 · 21 matching events');
  await expect(panel(page).getByRole('table').locator('tbody tr')).toHaveCount(
    1,
  );
  await expect(
    pagination(page).getByRole('button', { name: 'Previous' }),
  ).toBeEnabled();
  await expect(
    pagination(page).getByRole('button', { name: 'Next' }),
  ).toBeDisabled();
  expect([...new URL(calls.at(-1)!).searchParams.entries()]).toEqual([
    ['page', '2'],
    ['pageSize', '20'],
    ['status', 'FAILED'],
  ]);
  await pagination(page).getByRole('button', { name: 'Previous' }).click();
  await expect(
    panel(page).getByRole('status', { name: 'Automation event page' }),
  ).toHaveText('Page 1 · 21 matching events');
  await expect(panel(page).getByRole('table').locator('tbody tr')).toHaveCount(
    20,
  );
  await expect(
    pagination(page).getByRole('button', { name: 'Previous' }),
  ).toBeDisabled();
  expect(new URL(calls.at(-1)!).searchParams.get('page')).toBe('1');
  await expect(page.getByLabel('Submission count')).toHaveText('0');
});

test('disables navigation and hides previous rows while the next page loads', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(pattern, async (route) => {
    const pageNumber = Number(
      new URL(route.request().url()).searchParams.get('page'),
    );
    if (pageNumber === 2) await gate;
    await route.fulfill({ json: pageData(pageNumber) });
  });
  await page.goto('/');
  await expect(
    pagination(page).getByRole('button', { name: 'Next' }),
  ).toBeEnabled();
  await pagination(page).getByRole('button', { name: 'Next' }).click();
  await expect(panel(page).getByRole('status')).toHaveText(
    'Loading automation events…',
  );
  await expect(panel(page).getByRole('table')).toHaveCount(0);
  await expect(
    pagination(page).getByRole('button', { name: 'Previous' }),
  ).toBeDisabled();
  await expect(
    pagination(page).getByRole('button', { name: 'Next' }),
  ).toBeDisabled();
  await expect(
    panel(page).getByLabel('Event status', { exact: true }),
  ).toBeEnabled();
  release();
  await expect(
    panel(page).getByRole('status', { name: 'Automation event page' }),
  ).toHaveText('Page 2 · 21 matching events');
});

test('resets to page one when changing status from a later page', async ({
  page,
}) => {
  const calls: string[] = [];
  await page.route(pattern, (route) => {
    const url = new URL(route.request().url());
    calls.push(url.toString());
    const status = url.searchParams.get('status')!;
    return route.fulfill({
      json: pageData(
        Number(url.searchParams.get('page')),
        status,
        status === 'PENDING' ? 0 : 21,
      ),
    });
  });
  await page.goto('/');
  await expect(
    pagination(page).getByRole('button', { name: 'Next' }),
  ).toBeEnabled();
  await pagination(page).getByRole('button', { name: 'Next' }).click();
  await expect(
    panel(page).getByRole('status', { name: 'Automation event page' }),
  ).toHaveText('Page 2 · 21 matching events');
  await panel(page)
    .getByLabel('Event status', { exact: true })
    .selectOption('PENDING');
  await expect(
    panel(page).getByRole('status', { name: 'Automation event page' }),
  ).toHaveText('Page 1 · 0 matching events');
  expect([...new URL(calls.at(-1)!).searchParams.entries()]).toEqual([
    ['page', '1'],
    ['pageSize', '20'],
    ['status', 'PENDING'],
  ]);
  await expect(
    pagination(page).getByRole('button', { name: 'Previous' }),
  ).toBeDisabled();
  await expect(
    pagination(page).getByRole('button', { name: 'Next' }),
  ).toBeDisabled();
});

test('disables Next on a completely full last page', async ({ page }) => {
  await page.route(pattern, (route) =>
    route.fulfill({ json: pageData(1, 'FAILED', 20) }),
  );
  await page.goto('/');
  await expect(panel(page).getByRole('table').locator('tbody tr')).toHaveCount(
    20,
  );
  await expect(
    pagination(page).getByRole('button', { name: 'Next' }),
  ).toBeDisabled();
});

test('disables both directions when no events match', async ({ page }) => {
  await page.route(pattern, (route) =>
    route.fulfill({ json: pageData(1, 'FAILED', 0) }),
  );
  await page.goto('/');
  await expect(
    panel(page).getByRole('status', { name: 'Automation event page' }),
  ).toHaveText('Page 1 · 0 matching events');
  await expect(
    pagination(page).getByRole('button', { name: 'Previous' }),
  ).toBeDisabled();
  await expect(
    pagination(page).getByRole('button', { name: 'Next' }),
  ).toBeDisabled();
});

test('allows returning from an empty later page after the result count shrinks', async ({
  page,
}) => {
  let total = 21;
  await page.route(pattern, (route) => {
    const url = new URL(route.request().url());
    return route.fulfill({
      json: pageData(Number(url.searchParams.get('page')), 'FAILED', total),
    });
  });
  await page.goto('/');
  await expect(
    pagination(page).getByRole('button', { name: 'Next' }),
  ).toBeEnabled();
  await pagination(page).getByRole('button', { name: 'Next' }).click();
  await expect(
    panel(page).getByRole('status', { name: 'Automation event page' }),
  ).toHaveText('Page 2 · 21 matching events');
  total = 0;
  await panel(page).getByRole('button', { name: 'Refresh events' }).click();
  await expect(
    panel(page).getByRole('status', { name: 'Automation event page' }),
  ).toHaveText('Page 2 · 0 matching events');
  await expect(
    pagination(page).getByRole('button', { name: 'Previous' }),
  ).toBeEnabled();
  await expect(
    pagination(page).getByRole('button', { name: 'Next' }),
  ).toBeDisabled();
  await pagination(page).getByRole('button', { name: 'Previous' }).click();
  await expect(
    panel(page).getByRole('status', { name: 'Automation event page' }),
  ).toHaveText('Page 1 · 0 matching events');
});

test('keeps the current page and status when refreshing a later page', async ({
  page,
}) => {
  const calls: string[] = [];
  await page.route(pattern, (route) => {
    const url = new URL(route.request().url());
    calls.push(url.toString());
    return route.fulfill({
      json: pageData(
        Number(url.searchParams.get('page')),
        url.searchParams.get('status')!,
      ),
    });
  });
  await page.goto('/');
  await expect(
    pagination(page).getByRole('button', { name: 'Next' }),
  ).toBeEnabled();
  await pagination(page).getByRole('button', { name: 'Next' }).click();
  await expect(
    panel(page).getByRole('status', { name: 'Automation event page' }),
  ).toHaveText('Page 2 · 21 matching events');
  const before = calls.length;
  await panel(page).getByRole('button', { name: 'Refresh events' }).click();
  await expect(
    panel(page).getByRole('status', { name: 'Automation event page' }),
  ).toHaveText('Page 2 · 21 matching events');
  expect(calls).toHaveLength(before + 1);
  expect([...new URL(calls.at(-1)!).searchParams.entries()]).toEqual([
    ['page', '2'],
    ['pageSize', '20'],
    ['status', 'FAILED'],
  ]);
});
