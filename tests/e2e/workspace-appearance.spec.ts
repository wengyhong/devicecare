import {
  test,
  expect,
  signIn,
  fictionalStaff,
  fictionalClaimDetails,
} from './helpers/auth-mock';

for (const width of [375, 1440]) {
  test(`sign-in fits a ${width}px screen`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 960 });
    await page.goto('/');
    await expect(
      page.getByRole('button', { name: 'Sign in', exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`sign-in-${width}.png`),
    });
  });
  for (const [screen, path] of [
    ['overview', '/'],
    ['claims', '/claims'],
    ['devices', '/devices'],
    ['events', '/automation/events'],
    ['previews', '/automation/previews'],
    ['claim-details', `/claims/${fictionalClaimDetails.id}`],
  ]) {
    test(`${screen} remains usable at ${width}px`, async ({
      page,
      services,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 960 });
      services.staff = (route) =>
        route.fulfill({ json: { ...fictionalStaff, role: 'ADMIN' } });
      await signIn(page, path);
      await expect(page.getByRole('main')).toBeVisible();
      await expect(
        page.getByRole('main').locator('.system-card').first(),
      ).toBeVisible();
      await expect(page.getByRole('main').getByText(/^Loading/)).toHaveCount(0);
      await page.evaluate(() => document.fonts.ready);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: testInfo.outputPath(`${screen}-${width}.png`),
      });
    });
  }
}
