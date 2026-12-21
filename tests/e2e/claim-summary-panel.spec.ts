import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const summaryWindow = (page: Page) =>
  page.getByRole('dialog', { name: 'Claim summary', exact: true });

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
      body: `import ${JSON.stringify(`/@fs/${path.replace(/^\/+/, '')}`)};`,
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
  await expect(summaryWindow(page).getByRole('status')).toHaveText(
    'Mock AI summary — review against the claim record',
  );
  await expect(
    summaryWindow(page).getByText('Recorded submission.'),
  ).toBeVisible();
  await expect(
    summaryWindow(page).getByText('No outstanding action identified.'),
  ).toBeVisible();
  await summaryWindow(page)
    .getByRole('button', { name: 'Regenerate summary', exact: true })
    .click();
  await expect(summaryWindow(page).getByRole('status')).toHaveText(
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
  await expect(summaryWindow(page).getByRole('status')).toHaveText(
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
    await expect(summaryWindow(page).getByRole('alert')).toHaveText(message);
    failed = false;
    await panel.getByRole('button').click();
    await expect(
      summaryWindow(page).getByText('Mock summary.', { exact: true }),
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
  await expect(summaryWindow(page).getByRole('status')).toHaveText(
    'Generating summary…',
  );
  await expect.poll(() => calls).toBe(1);
  await expect(panel.getByRole('button')).toBeDisabled();
  await page
    .getByRole('button', { name: 'Close summary', exact: true })
    .click();
  release();
  await expect(panel).toHaveCount(0);
});

test('resets saved output when the claim changes', async ({ page }) => {
  await page.goto('/');
  const panel = page.getByRole('region', { name: 'Claim summary' });
  await panel.getByRole('button').click();
  await expect(
    summaryWindow(page).getByText('Mock summary.', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Change claim' }).click();
  await expect(
    summaryWindow(page).getByText('Mock summary.', { exact: true }),
  ).toHaveCount(0);
  await expect(panel.getByRole('button')).toBeEnabled();
});

test('moves with a mouse drag while the page remains usable and the summary stays fixed during scrolling', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Generate summary', exact: true })
    .click();
  const floating = summaryWindow(page);
  await expect(
    floating.getByText(data.summary.overview, { exact: true }),
  ).toBeVisible();
  await expect(floating).toHaveAttribute('aria-modal', 'false');
  const before = (await floating.boundingBox())!;
  const grip = (await floating
    .getByRole('button', { name: 'Move summary window' })
    .boundingBox())!;
  await page.mouse.move(grip.x + 80, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x - 120, grip.y + grip.height / 2 + 80, {
    steps: 8,
  });
  await page.mouse.up();
  await expect
    .poll(async () => (await floating.boundingBox())!.x)
    .toBeCloseTo(before.x - 200, 0);
  const moved = (await floating.boundingBox())!;
  expect(moved.y).toBeCloseTo(before.y + 80, 0);
  await page.evaluate(() => {
    document.body.style.minHeight = '2400px';
  });
  await page.mouse.move(20, 500);
  await page.mouse.wheel(0, 350);
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(0);
  expect((await floating.boundingBox())!.y).toBeCloseTo(moved.y, 0);
  await page.screenshot({
    path: testInfo.outputPath('floating-summary-desktop.png'),
  });
  await page.getByRole('button', { name: 'Change claim', exact: true }).click();
  await expect(floating).toHaveCount(0);
});

test('keyboard movement is bounded and closing/reopening retains the result without another generation', async ({
  page,
}) => {
  let calls = 0;
  await page.route(endpoint, (route) => {
    calls++;
    return route.fulfill({ json: data });
  });
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Generate summary', exact: true })
    .click();
  const floating = summaryWindow(page);
  await expect(
    floating.getByText(data.summary.overview, { exact: true }),
  ).toBeVisible();
  const grip = floating.getByRole('button', { name: 'Move summary window' });
  await grip.focus();
  const before = (await floating.boundingBox())!;
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowDown');
  const moved = (await floating.boundingBox())!;
  expect(moved.x).toBe(before.x - 20);
  expect(moved.y).toBe(before.y + 20);
  for (let index = 0; index < 40; index++)
    await page.keyboard.press('Shift+ArrowLeft');
  expect((await floating.boundingBox())!.x).toBe(12);
  await page.keyboard.press('Home');
  expect((await floating.boundingBox())!.x).toBe(before.x);
  await page.keyboard.press('Escape');
  await expect(floating).toHaveCount(0);
  const show = page.getByRole('button', { name: 'Show summary', exact: true });
  await expect(show).toBeFocused();
  await show.click();
  await expect(
    floating.getByText(data.summary.overview, { exact: true }),
  ).toBeVisible();
  expect(calls).toBe(1);
  await floating.getByRole('button', { name: 'Close summary window' }).click();
  await expect(show).toBeFocused();
});

test('a long summary stays reachable after resizing to a mobile viewport', async ({
  page,
}, testInfo) => {
  await page.route(endpoint, (route) =>
    route.fulfill({
      json: {
        ...data,
        summary: {
          ...data.summary,
          keyEvents: Array.from(
            { length: 5 },
            (_, index) =>
              `Recorded event ${index + 1}. ${'Fictional recorded detail. '.repeat(7)}`,
          ),
        },
      },
    }),
  );
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Generate summary', exact: true })
    .click();
  const floating = summaryWindow(page);
  await expect(
    floating.getByText(data.summary.overview, { exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 375, height: 667 });
  await expect
    .poll(async () => {
      const bounds = (await floating.boundingBox())!;
      return (
        bounds.x >= 12 &&
        bounds.y >= 12 &&
        bounds.x + bounds.width <= 363 &&
        bounds.y + bounds.height <= 655
      );
    })
    .toBe(true);
  await floating.getByText(/^Recorded event 5\./).scrollIntoViewIfNeeded();
  await expect(floating.getByText(/^Recorded event 5\./)).toBeVisible();
  await expect(
    floating.getByRole('button', { name: 'Close summary window' }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('floating-summary-mobile.png'),
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test('closing an in-flight summary allows a new request without the old result replacing it', async ({
  page,
}) => {
  let releaseFirst!: () => void;
  let releaseSecond!: () => void;
  const first = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  const second = new Promise<void>((resolve) => {
    releaseSecond = resolve;
  });
  let calls = 0;
  await page.route(endpoint, async (route) => {
    const call = ++calls;
    await (call === 1 ? first : second);
    await route
      .fulfill({
        json: {
          ...data,
          summary: { ...data.summary, overview: `Summary request ${call}.` },
        },
      })
      .catch(() => {});
  });
  await page.goto('/');
  const generate = page.getByRole('button', {
    name: 'Generate summary',
    exact: true,
  });
  await generate.click();
  await expect.poll(() => calls).toBe(1);
  await summaryWindow(page)
    .getByRole('button', { name: 'Close summary window' })
    .click();
  await generate.click();
  try {
    await expect.poll(() => calls).toBe(2);
    releaseFirst();
    await expect(summaryWindow(page).getByRole('status')).toHaveText(
      'Generating summary…',
    );
    await expect(generate).toBeDisabled();
  } finally {
    releaseFirst();
    releaseSecond();
  }
  await expect(
    summaryWindow(page).getByText('Summary request 2.', { exact: true }),
  ).toBeVisible();
  await expect(
    summaryWindow(page).getByText('Summary request 1.', { exact: true }),
  ).toHaveCount(0);
});
