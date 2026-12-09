import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const listPath = '**/api/claims/*/attachments';
const accessPath = '**/api/claims/*/attachments/*/access-url';
const photos = [
  {
    id: '22222222-2222-4222-8222-222222222222',
    mimeType: 'image/png',
    sizeBytes: 128,
    createdAt: '2026-12-08T23:30:00Z',
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    mimeType: 'image/webp',
    sizeBytes: 256,
    createdAt: '2026-12-07T04:00:00Z',
  },
];
const imageUrl =
  'https://exampleproject.supabase.co/storage/v1/object/sign/fictional/panel-photo.png?token=fictional';
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf1sAAAAASUVORK5CYII=',
  'base64',
);
function panel(page: Page) {
  return page.getByRole('region', { name: 'Claim photos', exact: true });
}
async function openPhoto(page: Page) {
  await page.goto('/');
  await panel(page)
    .getByRole('button', { name: 'View photo 1', exact: true })
    .click();
  await expect(panel(page).getByRole('img')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/claim-attachments-panel-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path}`)};`,
    }),
  );
  await page.route(listPath, (route) => route.fulfill({ json: photos }));
  await page.route(accessPath, (route) =>
    route.fulfill({ json: { url: imageUrl, expiresInSeconds: 60 } }),
  );
  await page.route(imageUrl, (route) =>
    route.fulfill({ contentType: 'image/png', body: png }),
  );
});

test('lists metadata in server order using UTC dates without requesting any access URL', async ({
  page,
}) => {
  let accessCalls = 0;
  await page.route(accessPath, (route) => {
    accessCalls++;
    return route.fulfill({ status: 500 });
  });
  await page.goto('/');
  await expect(
    panel(page).getByRole('heading', { name: 'Claim photos', exact: true }),
  ).toBeVisible();
  const rows = panel(page)
    .getByRole('list', { name: 'Attached photos' })
    .getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('image/png');
  await expect(rows.nth(0)).toContainText('128 bytes');
  await expect(rows.nth(0).locator('time')).toHaveText('2026-12-08');
  await expect(rows.nth(0).locator('time')).toHaveAttribute(
    'datetime',
    photos[0].createdAt,
  );
  await expect(rows.nth(1)).toContainText('image/webp');
  await expect(rows.nth(1).locator('time')).toHaveText('2026-12-07');
  await expect(panel(page).getByRole('img')).toHaveCount(0);
  expect(accessCalls).toBe(0);
});

test('selects one photo at a time by ID using keyboard-accessible buttons', async ({
  page,
}) => {
  const calls: string[] = [];
  await page.route(accessPath, (route) => {
    calls.push(route.request().url());
    return route.fulfill({ json: { url: imageUrl, expiresInSeconds: 60 } });
  });
  await page.goto('/');
  const first = panel(page).getByRole('button', {
    name: 'View photo 1',
    exact: true,
  });
  await first.focus();
  await page.keyboard.press('Enter');
  await expect(panel(page).getByRole('img')).toHaveCount(1);
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  expect(calls.length).toBeGreaterThan(0);
  expect(
    calls.every((url) => url.includes(`/${photos[0].id}/access-url`)),
  ).toBe(true);
  const before = calls.length;
  const second = panel(page).getByRole('button', {
    name: 'View photo 2',
    exact: true,
  });
  await second.click();
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  await expect(panel(page).getByRole('img')).toHaveCount(1);
  expect(
    calls
      .slice(before)
      .every((url) => url.includes(`/${photos[1].id}/access-url`)),
  ).toBe(true);
  expect(calls.length).toBeGreaterThan(before);
  await expect(page.getByLabel('Submission count')).toHaveText('0');
});

test('reloads on external notifications and manual refresh without refetching for unrelated parent updates', async ({
  page,
}) => {
  let calls = 0;
  let current = [photos[0]];
  await page.route(listPath, (route) => {
    calls++;
    return route.fulfill({ json: current });
  });
  await page.goto('/');
  await expect(panel(page).getByRole('listitem')).toHaveCount(1);
  const before = calls;
  current = photos;
  await page
    .getByRole('button', { name: 'Notify uploaded photo', exact: true })
    .click();
  await expect(panel(page).getByRole('listitem')).toHaveCount(2);
  expect(calls).toBe(before + 1);

  await page
    .getByRole('button', { name: 'Re-render parent', exact: true })
    .click();
  await expect(page.getByLabel('Parent update count')).toHaveText('1');
  expect(calls).toBe(before + 1);

  current = [photos[1]];
  await panel(page)
    .getByRole('button', { name: 'Refresh photos', exact: true })
    .click();
  await expect(panel(page).getByRole('listitem')).toHaveCount(1);
  await expect(panel(page).getByRole('listitem')).toContainText('image/webp');
  expect(calls).toBe(before + 2);

  current = photos;
  await page
    .getByRole('button', { name: 'Notify uploaded photo', exact: true })
    .click();
  await expect(panel(page).getByRole('listitem')).toHaveCount(2);
  expect(calls).toBe(before + 3);
});

test('shows an empty list without a viewer', async ({ page }) => {
  await page.route(listPath, (route) => route.fulfill({ json: [] }));
  await page.goto('/');
  await expect(panel(page).getByRole('status')).toHaveText(
    'No photos attached.',
  );
  await expect(panel(page).getByRole('list')).toHaveCount(0);
  await expect(panel(page).getByRole('img')).toHaveCount(0);
});

test('shows loading with refresh disabled', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(listPath, async (route) => {
    await gate;
    await route.fulfill({ json: photos }).catch(() => {});
  });
  await page.goto('/');
  await expect(panel(page).getByRole('status')).toHaveText(
    'Loading claim photos…',
  );
  await expect(
    panel(page).getByRole('button', { name: 'Refresh photos', exact: true }),
  ).toBeDisabled();
  release();
  await expect(panel(page).getByRole('listitem')).toHaveCount(2);
});

for (const [status, message] of [
  [400, 'The claim ID is invalid.'],
  [
    401,
    'Your session could not be verified. Please sign out and sign in again.',
  ],
  [403, "You do not have permission to view this claim's photos."],
  [404, 'No claim was found in your permitted scope.'],
  [503, 'Unable to load claim photos. Please try again.'],
] as const) {
  test(`reports list error ${status} without a viewer`, async ({ page }) => {
    await page.route(listPath, (route) => route.fulfill({ status }));
    await page.goto('/');
    await expect(panel(page).getByRole('alert')).toHaveText(message);
    await expect(panel(page).getByRole('img')).toHaveCount(0);
  });
}

test('refresh hides the viewer and drops a selection absent from the new list', async ({
  page,
}) => {
  await openPhoto(page);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(listPath, async (route) => {
    await gate;
    await route.fulfill({ json: [photos[1]] });
  });
  await panel(page)
    .getByRole('button', { name: 'Refresh photos', exact: true })
    .click();
  await expect(panel(page).getByRole('status')).toHaveText(
    'Loading claim photos…',
  );
  await expect(panel(page).getByRole('img')).toHaveCount(0);
  release();
  await expect(panel(page).getByRole('listitem')).toHaveCount(1);
  await expect(
    panel(page).getByRole('region', { name: 'Claim photo', exact: true }),
  ).toHaveCount(0);
  await expect(page.getByLabel('Submission count')).toHaveText('0');
});

test('refresh keeps a selection only when it remains in the successful list', async ({
  page,
}) => {
  await openPhoto(page);
  await panel(page)
    .getByRole('button', { name: 'Refresh photos', exact: true })
    .click();
  await expect(panel(page).getByRole('img')).toBeVisible();
  await expect(
    panel(page).getByRole('button', { name: 'View photo 1', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
});

test('a failed refresh hides the previously selected photo', async ({
  page,
}) => {
  await openPhoto(page);
  await page.route(listPath, (route) => route.fulfill({ status: 403 }));
  await panel(page)
    .getByRole('button', { name: 'Refresh photos', exact: true })
    .click();
  await expect(panel(page).getByRole('alert')).toHaveText(
    "You do not have permission to view this claim's photos.",
  );
  await expect(panel(page).getByRole('img')).toHaveCount(0);
});

test('changing claims hides the old viewer and does not select a different claim photo automatically', async ({
  page,
}) => {
  await openPhoto(page);
  await page.route(listPath, (route) => route.fulfill({ json: [photos[1]] }));
  await page.getByRole('button', { name: 'Change claim', exact: true }).click();
  await expect(panel(page).getByRole('listitem')).toHaveCount(1);
  await expect(panel(page).getByRole('img')).toHaveCount(0);
  await expect(
    panel(page).getByRole('button', { name: 'View photo 1', exact: true }),
  ).toHaveAttribute('aria-pressed', 'false');
});

for (const button of ['Clear token', 'Clear claim']) {
  test(`${button} removes the panel and selected photo`, async ({ page }) => {
    await openPhoto(page);
    await page.getByRole('button', { name: button, exact: true }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(page.getByRole('img')).toHaveCount(0);
  });
}
