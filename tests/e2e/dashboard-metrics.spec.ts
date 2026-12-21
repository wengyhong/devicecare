import { resolve } from 'node:path';
import { test, expect } from './helpers/auth-mock.js';

test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/dashboard-metrics-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path.replace(/^\/+/, '')}`)};`,
    }),
  );
});

for (const { query, expected } of [
  { query: '', expected: 'No resolved claims' },
  { query: '?average=0', expected: '0.0 hours' },
  { query: '?average=3.56', expected: '3.6 hours' },
]) {
  test(`displays headline counts and ${expected}`, async ({ page }) => {
    await page.goto(`/${query}`);
    await expect(page.locator('dt')).toHaveText([
      'Open claims',
      'Overdue assessments',
      'Average resolution time',
    ]);
    await expect(page.locator('dd')).toHaveText(['12', '3', expected]);
  });
}

for (const width of [375, 1280]) {
  test(`keeps metrics readable at viewport width ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/?average=3.56');
    await expect(page.locator('dd').last()).toHaveText('3.6 hours');
    const cards = page.locator('dl > div');
    const first = (await cards.nth(0).boundingBox())!;
    const second = (await cards.nth(1).boundingBox())!;
    if (width < 640) {
      expect(second.y).toBeGreaterThan(first.y);
    } else {
      expect(second.y).toBe(first.y);
      expect(second.x).toBeGreaterThan(first.x);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}
