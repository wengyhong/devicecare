import { resolve } from 'node:path';
import { test, expect } from './helpers/auth-mock.js';

const claimId = '22222222-2222-4222-8222-000000000001';
const eventId = '11111111-1111-4111-8111-000000000001';
test.use({ locale: 'en-GB', timezoneId: 'Asia/Kuala_Lumpur' });

test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/outbox-event-list-table-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path.replace(/^\/+/, '')}`)};`,
    }),
  );
});

test('renders accessible headers, readable statuses, counts, and error fallbacks', async ({
  page,
}) => {
  await page.goto('/');
  const table = page.getByRole('table', { name: /Automation events/ });
  await expect(table.getByRole('columnheader')).toHaveText([
    'Event ID',
    'Claim ID',
    'Event type',
    'Status',
    'Attempts',
    'Latest error',
    'Created',
    'Next attempt',
    'Actions',
  ]);
  await expect(table.locator('th[scope="col"]')).toHaveCount(9);
  const rows = table.locator('tbody tr');
  await expect(rows).toHaveCount(4);
  await expect(rows.locator('td:nth-child(4)')).toHaveText([
    'Pending',
    'Processing',
    'Delivered',
    'Failed',
  ]);
  await expect(rows.locator('td:nth-child(5)')).toHaveText([
    '0',
    '1',
    '2',
    '5',
  ]);
  await expect(rows.locator('td:nth-child(6)')).toHaveText([
    'None',
    'None',
    'None',
    'network',
  ]);
  await expect(rows.locator('td:nth-child(3)')).toHaveText(
    Array(4).fill('claim.submitted'),
  );
});

test('selects the claim ID rather than its different event ID', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: claimId, exact: true }).click();
  await expect(page.getByLabel('Selected claim')).toHaveText(claimId);
  await expect(page.getByLabel('Selected claim')).not.toHaveText(eventId);
});

test('supports keyboard activation of claim buttons', async ({ page }) => {
  await page.goto('/');
  const button = page.getByRole('button', { name: claimId, exact: true });
  await button.focus();
  await expect(button).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Selected claim')).toHaveText(claimId);
});

test('renders claim IDs as plain text without a selection callback', async ({
  page,
}) => {
  await page.goto('/?plain');
  await expect(page.getByRole('button')).toHaveCount(0);
  await expect(
    page.locator('tbody tr').first().locator('td').nth(1),
  ).toHaveText(claimId);
});

test('formats local times and shows next-attempt time only for pending events', async ({
  page,
}) => {
  await page.goto('/');
  const rows = page.locator('tbody tr');
  const created = rows.first().locator('td').nth(6).locator('time');
  await expect(created).toHaveAttribute('datetime', '2026-12-14T04:00:00.000Z');
  await expect(created).toHaveText('14/12/2026, 12:00:00');
  const next = rows.first().locator('td').nth(7).locator('time');
  await expect(next).toHaveAttribute('datetime', '2026-12-14T04:05:00.000Z');
  await expect(next).toHaveText('14/12/2026, 12:05:00');
  for (const index of [1, 2, 3]) {
    await expect(rows.nth(index).locator('td').nth(7)).toHaveText('—');
    await expect(
      rows.nth(index).locator('td').nth(7).locator('time'),
    ).toHaveCount(0);
  }
});

test('renders supplied strings as text rather than HTML', async ({ page }) => {
  await page.goto('/?unsafe');
  await expect(
    page.locator('tbody tr').first().locator('td').nth(2),
  ).toHaveText('<img src=x onerror=alert(1)>');
  await expect(page.locator('tbody tr').last().locator('td').nth(5)).toHaveText(
    '<script>alert(1)</script>',
  );
  await expect(page.locator('table img, table script')).toHaveCount(0);
});

test('leaves empty-state messaging to the parent panel', async ({ page }) => {
  await page.goto('/?empty');
  await expect(
    page.getByRole('table', { name: /Automation events/ }),
  ).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(0);
});

for (const width of [375, 1280]) {
  test(`contains wide content in a horizontally scrollable wrapper at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/?long');
    await expect(page.locator('tbody tr')).toHaveCount(4);
    const dimensions = await page.locator('table').evaluate((table) => {
      const wrapper = table.parentElement!;
      return {
        overflowX: getComputedStyle(wrapper).overflowX,
        wrapperWidth: wrapper.clientWidth,
        contentWidth: wrapper.scrollWidth,
        pageWidth: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
      };
    });
    expect(dimensions.overflowX).toBe('auto');
    if (width < 640) {
      expect(dimensions.contentWidth).toBeGreaterThan(dimensions.wrapperWidth);
    }
    expect(dimensions.pageWidth).toBeLessThanOrEqual(dimensions.viewport);
  });
}
