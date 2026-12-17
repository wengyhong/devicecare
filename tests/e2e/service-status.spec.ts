import { test, expect } from './helpers/auth-mock';

for (const failure of ['unavailable', 'malformed health response']) {
  test(`service feedback recovers from ${failure} without blocking sign-in`, async ({
    page,
  }) => {
    let healthy = false;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('http://127.0.0.1:3002/api/health', async (route) => {
      if (!healthy)
        return route.fulfill(
          failure === 'unavailable'
            ? { status: 503 }
            : { json: { status: 'ok' } },
        );
      await gate;
      return route.fulfill({
        json: {
          status: 'ok',
          service: 'devicecare-api',
          timestamp: new Date().toISOString(),
          checks: { database: 'ok' },
        },
      });
    });
    await page.goto('/sign-in');
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
    await page.getByText('Backend unavailable', { exact: true }).click();
    await expect(page.getByRole('status')).toContainText(
      'Could not reach the API',
    );
    healthy = true;
    try {
      await page.getByRole('button', { name: 'Check connection' }).click();
      await expect(
        page.getByText('Checking connection…', { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Check connection' }),
      ).toBeDisabled();
      await expect(
        page.getByRole('button', { name: 'Sign in', exact: true }),
      ).toBeEnabled();
    } finally {
      release();
    }
    await expect(
      page.getByText('Connected & ready', { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Check connection' }),
    ).toBeEnabled();
  });
}
