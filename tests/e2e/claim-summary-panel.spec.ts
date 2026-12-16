import { resolve } from 'node:path';
import { test, expect } from './helpers/auth-mock.js';

const endpoint = 'http://127.0.0.1:3002/api/claims/*/summary';
const data = {
  mode: 'mock',
  summary: {
    overview: 'Mock summary.',
    keyEvents: ['Recorded submission.'],
    outstandingAction: null,
  },
};

test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/claim-summary-panel-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path}`)};`,
    }),
  );
  await page.route(endpoint, (route) => route.fulfill({ json: data }));
});

test('generates only on click, renders a labelled summary and supports regeneration without submitting the form', async ({
  page,
}) => {
  let calls = 0;
  await page.route(endpoint, (route) => {
    calls++;
    return route.fulfill({ json: data });
  });
  await page.goto('/');
  const panel = page.getByRole('region', { name: 'Claim summary' });
  await expect(
    panel.getByRole('button', { name: 'Generate summary' }),
  ).toBeVisible();
  expect(calls).toBe(0);
  await panel.getByRole('button').click();
  await expect(panel.getByRole('status')).toHaveText(
    'Mock AI summary — review against the claim record',
  );
  await expect(panel.getByText('Recorded submission.')).toBeVisible();
  await expect(
    panel.getByText('No outstanding action identified.'),
  ).toBeVisible();
  await panel.getByRole('button').click();
  await expect(panel.getByRole('status')).toHaveText(
    'Mock AI summary — review against the claim record',
  );
  expect(calls).toBe(2);
  await expect(page.getByLabel('Form submits')).toHaveText('0');
});

test('labels Gemini output as AI-generated and retains the review reminder', async ({
  page,
}) => {
  await page.route(endpoint, (route) =>
    route.fulfill({ json: { ...data, mode: 'gemini' } }),
  );
  await page.goto('/');
  const panel = page.getByRole('region', { name: 'Claim summary' });
  await panel.getByRole('button', { name: 'Generate summary' }).click();
  await expect(panel.getByRole('status')).toHaveText(
    'AI-generated summary — review against the claim record',
  );
});

for (const [status, message] of [
  [400, 'The claim ID is invalid.'],
  [
    401,
    'Your session could not be verified. Please sign out and sign in again.',
  ],
  [403, 'You do not have permission to generate this summary.'],
  [404, 'No claim was found in your permitted scope.'],
  [503, 'Unable to generate the claim summary. Please try again.'],
  [502, 'Unable to generate the claim summary. Please try again.'],
] as const) {
  test(`reports HTTP ${status} and permits recovery`, async ({ page }) => {
    let failed = true;
    await page.route(endpoint, (route) =>
      failed ? route.fulfill({ status }) : route.fulfill({ json: data }),
    );
    await page.goto('/');
    const panel = page.getByRole('region', { name: 'Claim summary' });
    await panel.getByRole('button').click();
    await expect(panel.getByRole('alert')).toHaveText(message);
    failed = false;
    await panel.getByRole('button').click();
    await expect(
      panel.getByText('Mock summary.', { exact: true }),
    ).toBeVisible();
  });
}

test('prevents concurrent clicks and ignores an aborted response after closing', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  await page.route(endpoint, async (route) => {
    calls++;
    await gate;
    await route.fulfill({ json: data }).catch(() => {});
  });
  await page.goto('/');
  const panel = page.getByRole('region', { name: 'Claim summary' });
  await panel.getByRole('button').evaluate((button) => {
    (button as HTMLButtonElement).click();
    (button as HTMLButtonElement).click();
  });
  await expect(panel.getByRole('status')).toHaveText('Generating summary…');
  await expect.poll(() => calls).toBe(1);
  await expect(panel.getByRole('button')).toBeDisabled();
  await page.getByRole('button', { name: 'Close summary' }).click();
  release();
  await expect(panel).toHaveCount(0);
});

test('resets saved output when the claim changes', async ({ page }) => {
  await page.goto('/');
  const panel = page.getByRole('region', { name: 'Claim summary' });
  await panel.getByRole('button').click();
  await expect(panel.getByText('Mock summary.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Change claim' }).click();
  await expect(panel.getByText('Mock summary.', { exact: true })).toHaveCount(
    0,
  );
  await expect(panel.getByRole('button')).toBeEnabled();
});
