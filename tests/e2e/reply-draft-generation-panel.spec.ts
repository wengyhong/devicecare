import { resolve } from 'node:path';
import { test, expect } from './helpers/auth-mock.js';
import { fictionalReplyDraft as draft } from './fixtures/reply-draft-data.js';

const endpoint = 'http://127.0.0.1:3002/api/claims/*/reply-drafts';

test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/reply-drafts-panel-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path}`)};`,
    }),
  );
  await page.route(endpoint, (route) => route.fulfill({ json: [] }));
});

test('generates only on click, refreshes the saved list, and leaves the draft pending review', async ({
  page,
}) => {
  let posts = 0;
  let readsAfterSave = 0;
  await page.route(endpoint, (route) => {
    if (route.request().method() === 'POST') {
      posts++;
      return route.fulfill({ status: 201, json: draft });
    }
    if (posts) readsAfterSave++;
    return route.fulfill({
      json: posts ? [{ ...draft, isOutdated: false }] : [],
    });
  });
  await page.goto('/');
  const panel = page.getByRole('region', { name: 'Customer reply drafts' });
  const button = panel.getByRole('button', {
    name: 'Generate reply draft',
    exact: true,
  });
  await expect(button).toBeEnabled();
  expect(posts).toBe(0);
  await button.click();
  await expect(
    panel.getByRole('article', { name: draft.subject }),
  ).toBeVisible();
  await expect(
    panel.getByText('Pending review', { exact: true }),
  ).toBeVisible();
  await expect(
    panel.getByText('Reply draft saved. Review it before use.'),
  ).toBeVisible();
  expect(posts).toBe(1);
  expect(readsAfterSave).toBeGreaterThan(0);
  await expect(page.getByLabel('Form submits')).toHaveText('0');
});

test('prevents duplicate clicks and refresh while generation is in flight', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let posts = 0;
  await page.route(endpoint, async (route) => {
    if (route.request().method() !== 'POST') return route.fulfill({ json: [] });
    posts++;
    await gate;
    await route.fulfill({ status: 201, json: draft }).catch(() => {});
  });
  await page.goto('/');
  const panel = page.getByRole('region', { name: 'Customer reply drafts' });
  const button = panel.getByRole('button', {
    name: 'Generate reply draft',
    exact: true,
  });
  await expect(button).toBeEnabled();
  await button.evaluate((node) => {
    (node as HTMLButtonElement).click();
    (node as HTMLButtonElement).click();
  });
  await expect(
    panel.getByRole('button', { name: 'Generating reply draft…', exact: true }),
  ).toBeDisabled();
  await expect(
    panel.getByRole('button', { name: 'Refresh drafts' }),
  ).toBeDisabled();
  await expect.poll(() => posts).toBe(1);
  release();
  await expect(
    panel.getByText('Reply draft saved. Review it before use.'),
  ).toBeVisible();
  expect(posts).toBe(1);
});

for (const [status, message] of [
  [400, 'The claim ID is invalid. Refresh drafts before trying again.'],
  [
    401,
    'Your session could not be verified. Please sign out and sign in again.',
  ],
  [403, 'You do not have permission to generate reply drafts for this claim.'],
  [404, 'No claim was found in your permitted scope.'],
  [
    409,
    'The claim changed while generating the reply. Refresh drafts before trying again.',
  ],
  [
    502,
    'Unable to confirm reply draft creation. Refresh drafts before trying again.',
  ],
] as const) {
  test(`reports generation HTTP ${status} and requires refresh before another attempt`, async ({
    page,
  }) => {
    let failed = true;
    let posts = 0;
    await page.route(endpoint, (route) => {
      if (route.request().method() !== 'POST')
        return route.fulfill({ json: [] });
      posts++;
      return failed
        ? route.fulfill({ status })
        : route.fulfill({ status: 201, json: draft });
    });
    await page.goto('/');
    const panel = page.getByRole('region', { name: 'Customer reply drafts' });
    const button = panel.getByRole('button', {
      name: 'Generate reply draft',
      exact: true,
    });
    await expect(button).toBeEnabled();
    await button.click();
    await expect(panel.getByRole('alert')).toHaveText(message);
    await expect(button).toBeDisabled();
    expect(posts).toBe(1);
    failed = false;
    await panel.getByRole('button', { name: 'Refresh drafts' }).click();
    await expect(button).toBeEnabled();
    await button.click();
    await expect(
      panel.getByText('Reply draft saved. Review it before use.'),
    ).toBeVisible();
    expect(posts).toBe(2);
  });
}

test('handles a lost success response by requiring a read before retrying', async ({
  page,
}) => {
  let saved = false;
  let posts = 0;
  await page.route(endpoint, (route) => {
    if (route.request().method() === 'POST') {
      saved = true;
      posts++;
      return route.abort('failed');
    }
    return route.fulfill({
      json: saved ? [{ ...draft, isOutdated: false }] : [],
    });
  });
  await page.goto('/');
  const panel = page.getByRole('region', { name: 'Customer reply drafts' });
  const button = panel.getByRole('button', {
    name: 'Generate reply draft',
    exact: true,
  });
  await expect(button).toBeEnabled();
  await button.click();
  await expect(panel.getByRole('alert')).toHaveText(
    'Unable to confirm reply draft creation. Refresh drafts before trying again.',
  );
  await expect(button).toBeDisabled();
  await panel.getByRole('button', { name: 'Refresh drafts' }).click();
  await expect(
    panel.getByRole('article', { name: draft.subject }),
  ).toBeVisible();
  expect(posts).toBe(1);
});

for (const action of [
  'Change claim',
  'Change session',
  'Close drafts',
  'Sign out',
]) {
  test(`ignores a late generation response after ${action}`, async ({
    page,
  }) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let posts = 0;
    await page.route(endpoint, async (route) => {
      if (route.request().method() !== 'POST')
        return route.fulfill({ json: [] });
      posts++;
      await gate;
      await route.fulfill({ status: 201, json: draft }).catch(() => {});
    });
    await page.goto('/');
    const panel = page.getByRole('region', { name: 'Customer reply drafts' });
    const button = panel.getByRole('button', {
      name: 'Generate reply draft',
      exact: true,
    });
    await expect(button).toBeEnabled();
    await button.click();
    await expect.poll(() => posts).toBe(1);
    await page.getByRole('button', { name: action, exact: true }).click();
    release();
    await expect(
      page.getByText('Reply draft saved. Review it before use.'),
    ).toHaveCount(0);
    await expect(
      page.getByRole('article', { name: draft.subject }),
    ).toHaveCount(0);
    if (action === 'Change claim' || action === 'Change session')
      await expect(button).toBeEnabled();
  });
}
