import { resolve } from 'node:path';
import { test, expect } from './helpers/auth-mock.js';

const url = 'http://127.0.0.1:3002/api/claims/assignable-assessors';
const assessor = {
  id: '11111111-1111-4111-8111-111111111111',
  displayName: 'Fictional Warehouse Staff',
};

test.beforeEach(async ({ page }) => {
  // Exercise the real component and hook without adding a test route to the app.
  const path = resolve(
    'tests/e2e/fixtures/assessor-select-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path.replace(/^\/+/, '')}`)};`,
    }),
  );
  await page.route(url, (route) => route.fulfill({ json: [assessor] }));
});

test('labels the required selector and reports the selected UUID instead of its name', async ({
  page,
}) => {
  await page.goto('/');
  const select = page.getByRole('combobox', { name: 'Warehouse assessor' });
  await expect(select).toBeVisible();
  await expect(select).toHaveAttribute('required', '');
  await expect(select).toHaveValue('');
  await select.selectOption({ label: assessor.displayName });
  await expect(select).toHaveValue(assessor.id);
  await expect(page.getByLabel('Selected assessor')).toHaveText(assessor.id);
});

test('supports disabling the selector', async ({ page }) => {
  await page.goto('/');
  const select = page.getByRole('combobox', { name: 'Warehouse assessor' });
  await expect(select).toBeEnabled();
  await page.getByRole('button', { name: 'Toggle disabled' }).click();
  await expect(select).toBeDisabled();
});

test('shows an empty directory without a selectable input', async ({
  page,
}) => {
  await page.route(url, (route) => route.fulfill({ json: [] }));
  await page.goto('/');
  await expect(
    page.getByText('No active warehouse assessors are available.'),
  ).toBeVisible();
  await expect(page.getByRole('combobox')).toHaveCount(0);
});

for (const [status, message] of [
  [401, 'Sign in to load assessors.'],
  [403, 'Only administrators can assign assessors.'],
] as const) {
  test(`shows the ${status} response without exposing a selector`, async ({
    page,
  }) => {
    await page.route(url, (route) => route.fulfill({ status }));
    await page.goto('/');
    await expect(page.getByRole('alert')).toHaveText(message);
    await expect(page.getByRole('combobox')).toHaveCount(0);
  });
}

test('retries a failed load without submitting the surrounding form', async ({
  page,
}) => {
  let calls = 0;
  let fail = true;
  await page.route(url, async (route) => {
    calls += 1;
    if (fail) await route.fulfill({ status: 500 });
    else await route.fulfill({ json: [assessor] });
  });
  await page.goto('/');
  await expect(page.getByRole('alert')).toHaveText(
    'Unable to load assessors. Please try again.',
  );
  const beforeRetry = calls;
  fail = false;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByRole('combobox')).toBeVisible();
  expect(calls).toBe(beforeRetry + 1);
  await expect(page.getByLabel('Submission count')).toHaveText('0');
});

test('shows a loading state and ignores a late result after signing out', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(url, async (route) => {
    await gate;
    await route.fulfill({ json: [assessor] }).catch(() => {});
  });
  await page.goto('/');
  await expect(page.getByText('Loading assessors...')).toBeVisible();
  await page.getByRole('button', { name: 'Clear token' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'Sign in to load assessors.',
  );
  release();
  await expect(page.getByRole('combobox')).toHaveCount(0);
});

test('uses a changed token and replaces choices from the previous session', async ({
  page,
}) => {
  const tokens: (string | undefined)[] = [];
  await page.route(url, (route) => {
    const token = route.request().headers().authorization;
    tokens.push(token);
    return route.fulfill({
      json: [
        {
          ...assessor,
          displayName:
            token === 'Bearer fictional-new-token'
              ? 'New Session Assessor'
              : assessor.displayName,
        },
      ],
    });
  });
  await page.goto('/');
  await expect(
    page.getByRole('option', { name: assessor.displayName }),
  ).toHaveCount(1);
  await page.getByRole('button', { name: 'Change token' }).click();
  await expect(
    page.getByRole('option', { name: 'New Session Assessor' }),
  ).toHaveCount(1);
  await expect(
    page.getByRole('option', { name: assessor.displayName }),
  ).toHaveCount(0);
  expect(tokens).toContain('Bearer fictional-new-token');
});
