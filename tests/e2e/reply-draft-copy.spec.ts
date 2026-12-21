import { resolve } from 'node:path';
import { test, expect } from './helpers/auth-mock.js';
import { fictionalReplyDraft as draft } from './fixtures/reply-draft-data.js';

const endpoint = 'http://127.0.0.1:3002/api/claims/*/reply-drafts';
const reviewed = {
  ...draft,
  reviewStatus: 'REVIEWED',
  reviewedById: draft.generatedById,
  reviewedAt: draft.createdAt,
  isOutdated: false,
};

test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/reply-drafts-panel-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path.replace(/^\/+/, '')}`)};`,
    }),
  );
  await page.route(endpoint, (route) => route.fulfill({ json: [reviewed] }));
  // Keep tests from changing the user's operating-system clipboard.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          sessionStorage.setItem('test-copied-reply', text);
        },
      },
    });
  });
});

test('offers copying only for a current reviewed draft', async ({ page }) => {
  await page.route(endpoint, (route) =>
    route.fulfill({
      json: [
        { ...draft, subject: 'Pending reply', isOutdated: false },
        {
          ...reviewed,
          id: '55555555-5555-4555-8555-555555555555',
          subject: 'Reviewed reply',
        },
        {
          ...reviewed,
          id: '66666666-6666-4666-8666-666666666666',
          subject: 'Outdated reply',
          isOutdated: true,
        },
      ],
    }),
  );
  await page.goto('/');
  await expect(page.getByRole('article')).toHaveCount(3);
  await expect(
    page
      .getByRole('article', { name: 'Pending reply', exact: true })
      .getByRole('button', { name: 'Copy reply', exact: true }),
  ).toHaveCount(0);
  await expect(
    page
      .getByRole('article', { name: 'Reviewed reply', exact: true })
      .getByRole('button', { name: 'Copy reply', exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('article', { name: 'Outdated reply', exact: true })
      .getByRole('button', { name: 'Copy reply', exact: true }),
  ).toHaveCount(0);
});

test('copies the entire body including line breaks from a collapsed preview', async ({
  page,
}) => {
  const body =
    `Recorded claim update.\n\n${'Fictional recorded assessment details. '.repeat(30)}`.trim();
  await page.route(endpoint, (route) =>
    route.fulfill({ json: [{ ...reviewed, body }] }),
  );
  await page.goto('/');
  await expect(
    page.getByRole('button', { name: 'Read full draft', exact: true }),
  ).toHaveAttribute('aria-expanded', 'false');
  expect(
    await page.evaluate(() => sessionStorage.getItem('test-copied-reply')),
  ).toBeNull();
  await page.getByRole('button', { name: 'Copy reply', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Copied', exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => sessionStorage.getItem('test-copied-reply')),
  ).toBe(body);
  await expect(page.getByLabel('Form submits')).toHaveText('0');
});

test('reports clipboard denial and allows a successful retry', async ({
  page,
}) => {
  await page.goto('/');
  await page.evaluate(() => {
    let denied = true;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          if (denied) {
            denied = false;
            throw new DOMException('Denied', 'NotAllowedError');
          }
          sessionStorage.setItem('test-copied-reply', text);
        },
      },
    });
  });
  await page.getByRole('button', { name: 'Copy reply', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'Unable to copy. Select the reply text and copy it manually.',
  );
  await page.getByRole('button', { name: 'Copy reply', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Copied', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(
    await page.evaluate(() => sessionStorage.getItem('test-copied-reply')),
  ).toBe(draft.body);
});

test('handles a browser without the Clipboard API', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    }),
  );
  await page.getByRole('button', { name: 'Copy reply', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'Unable to copy. Select the reply text and copy it manually.',
  );
  await expect(
    page.getByRole('button', { name: 'Copy reply', exact: true }),
  ).toBeEnabled();
});

test('hides copying while editing and restores it after cancellation', async ({
  page,
}) => {
  await page.goto('/');
  await expect(
    page.getByRole('button', { name: 'Copy reply', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Edit draft', exact: true }).click();
  await expect(
    page.getByRole('form', { name: 'Edit reply draft', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Copy reply', exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Cancel editing', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Copy reply', exact: true }),
  ).toBeVisible();
});
