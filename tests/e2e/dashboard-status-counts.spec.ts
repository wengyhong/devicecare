import { resolve } from 'node:path';
import { test, expect } from './helpers/auth-mock.js';

test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/dashboard-status-counts-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path.replace(/^\/+/, '')}`)};`,
    }),
  );
});

for (const { query, counts } of [
  { query: '', counts: ['7', '3', '0', '2', '11'] },
  { query: '?empty', counts: ['0', '0', '0', '0', '0'] },
]) {
  test(`shows all five statuses with ${query ? 'empty' : 'mixed'} counts`, async ({
    page,
  }) => {
    await page.goto(`/${query}`);
    const section = page.getByRole('region', {
      name: 'Claims by status',
      exact: true,
    });
    await expect(
      section.getByRole('heading', { name: 'Claims by status', level: 3 }),
    ).toBeVisible();
    await expect(section.locator('dt')).toHaveText([
      'Submitted',
      'Assessment',
      'Decision pending',
      'Action in progress',
      'Resolved',
    ]);
    await expect(section.locator('dd')).toHaveText(counts);
    await expect(section.getByRole('link')).toHaveCount(5);
    for (const [index, status] of [
      'SUBMITTED',
      'ASSESSMENT',
      'DECISION_PENDING',
      'ACTION_IN_PROGRESS',
      'RESOLVED',
    ].entries()) {
      await expect(section.getByRole('link').nth(index)).toHaveAttribute(
        'href',
        `/claims?status=${status}`,
      );
    }
  });
}

for (const width of [375, 768, 1024, 1280]) {
  test(`lays out status counts without overflow at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await expect(page.locator('dd')).toHaveCount(5);
    const cards = page.locator('dl > div');
    const first = (await cards.nth(0).boundingBox())!;
    const second = (await cards.nth(1).boundingBox())!;
    const third = (await cards.nth(2).boundingBox())!;
    if (width < 640) {
      expect(second.y).toBeGreaterThan(first.y);
    } else {
      expect(second.y).toBe(first.y);
      expect(second.x).toBeGreaterThan(first.x);
      if (width < 1024) expect(third.y).toBeGreaterThan(first.y);
      else expect(third.y).toBe(first.y);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}
