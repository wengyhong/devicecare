import type { Page } from '@playwright/test';
import { resolve } from 'node:path';
import { test, expect } from './helpers/auth-mock.js';
import { fictionalReplyDraft as draft } from './fixtures/reply-draft-data.js';

const listEndpoint = 'http://127.0.0.1:3002/api/claims/*/reply-drafts';
const editEndpoint = `${listEndpoint}/*`;
const listed = { ...draft, isOutdated: false };
const panel = (page: Page) =>
  page.getByRole('region', { name: 'Customer reply drafts' });
const form = (page: Page) =>
  panel(page).getByRole('form', { name: 'Edit reply draft' });

async function openEditor(page: Page) {
  await page.goto('/');
  await panel(page)
    .getByRole('button', { name: 'Edit draft', exact: true })
    .click();
  await expect(form(page)).toBeVisible();
}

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
  await page.route(listEndpoint, (route) => route.fulfill({ json: [listed] }));
  await page.route(editEndpoint, (route) => route.fulfill({ status: 500 }));
});

test('edits reviewed content, clears approval, and refreshes the list after saving', async ({
  page,
}) => {
  let edited = false;
  let posted: unknown;
  const reviewed = {
    ...listed,
    reviewStatus: 'REVIEWED',
    reviewedById: draft.generatedById,
    reviewedAt: draft.createdAt,
  };
  const updated = {
    ...draft,
    subject: 'Edited fictional subject',
    body: 'Your claim awaits a decision.',
    version: 2,
  };
  await page.route(listEndpoint, (route) =>
    route.fulfill({
      json: [edited ? { ...updated, isOutdated: false } : reviewed],
    }),
  );
  await page.route(editEndpoint, (route) => {
    expect(route.request().method()).toBe('PATCH');
    expect(route.request().headers().authorization).toBe(
      'Bearer fictional-drafts-token',
    );
    posted = route.request().postDataJSON();
    edited = true;
    return route.fulfill({ json: updated });
  });
  await openEditor(page);
  await form(page)
    .getByLabel('Subject', { exact: true })
    .fill(' Edited fictional subject ');
  await form(page)
    .getByLabel('Reply', { exact: true })
    .fill(' Your claim awaits a decision. ');
  await form(page).getByRole('button', { name: 'Save changes' }).click();
  await expect(form(page)).toHaveCount(0);
  await expect(
    panel(page).getByRole('heading', { name: updated.subject }),
  ).toBeVisible();
  await expect(
    panel(page).getByText('Pending review', { exact: true }),
  ).toBeVisible();
  await expect(panel(page).getByText('Reviewed', { exact: true })).toHaveCount(
    0,
  );
  await expect(
    panel(page).getByText('Changes saved. This draft requires review.'),
  ).toBeVisible();
  expect(posted).toEqual({
    subject: updated.subject,
    body: updated.body,
    references: draft.references,
    expectedVersion: 1,
  });
  await expect(page.getByLabel('Form submits')).toHaveText('0');
});

test('permits retaining selected existing sources', async ({ page }) => {
  const withPolicy = {
    ...listed,
    references: [
      ...draft.references,
      { source: 'policy', sectionId: 'independent-checks-and-human-decisions' },
    ],
  };
  await page.route(listEndpoint, (route) =>
    route.fulfill({ json: [withPolicy] }),
  );
  let posted: unknown;
  await page.route(editEndpoint, (route) => {
    posted = route.request().postDataJSON();
    return route.fulfill({ json: { ...draft, version: 2 } });
  });
  await openEditor(page);
  await form(page)
    .getByRole('checkbox', {
      name: 'Fictional policy: Independent checks and human decisions',
    })
    .uncheck();
  await form(page).getByRole('button', { name: 'Save changes' }).click();
  await expect(form(page)).toHaveCount(0);
  expect(posted).toMatchObject({
    references: draft.references,
    expectedVersion: 1,
  });
});

test('validates whitespace-only content and requires at least one selected source before sending', async ({
  page,
}) => {
  let calls = 0;
  await page.route(editEndpoint, (route) => {
    calls++;
    return route.fulfill({ status: 500 });
  });
  await openEditor(page);
  await form(page).getByLabel('Subject', { exact: true }).fill('   ');
  await form(page).getByRole('button', { name: 'Save changes' }).click();
  await expect(form(page).getByRole('alert')).toContainText(
    'select at least one source',
  );
  await form(page)
    .getByLabel('Subject', { exact: true })
    .fill('Fictional subject');
  await form(page).getByRole('checkbox', { name: 'Claim status' }).uncheck();
  await form(page).getByRole('button', { name: 'Save changes' }).click();
  await expect(form(page).getByRole('alert')).toBeVisible();
  expect(calls).toBe(0);
});

test('cancels unsaved edits without a request', async ({ page }) => {
  let calls = 0;
  await page.route(editEndpoint, (route) => {
    calls++;
    return route.fulfill({ status: 500 });
  });
  await openEditor(page);
  await form(page)
    .getByLabel('Subject', { exact: true })
    .fill('Discard this edit');
  await form(page).getByRole('button', { name: 'Cancel editing' }).click();
  await expect(form(page)).toHaveCount(0);
  await panel(page)
    .getByRole('button', { name: 'Edit draft', exact: true })
    .click();
  await expect(form(page).getByLabel('Subject', { exact: true })).toHaveValue(
    draft.subject,
  );
  expect(calls).toBe(0);
});

test('prevents duplicate submissions and disables competing actions while saving', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  await page.route(editEndpoint, async (route) => {
    calls++;
    await gate;
    await route.fulfill({ json: { ...draft, version: 2 } }).catch(() => {});
  });
  await openEditor(page);
  await form(page).evaluate((node) => {
    (node as HTMLFormElement).requestSubmit();
    (node as HTMLFormElement).requestSubmit();
  });
  await expect(
    form(page).getByRole('button', { name: 'Saving reply…' }),
  ).toBeDisabled();
  await expect(
    panel(page).getByRole('button', { name: 'Refresh drafts', exact: true }),
  ).toBeDisabled();
  await expect(
    panel(page).getByRole('button', {
      name: 'Generate reply draft',
      exact: true,
    }),
  ).toBeDisabled();
  await expect.poll(() => calls).toBe(1);
  release();
  await expect(form(page)).toHaveCount(0);
  expect(calls).toBe(1);
});

for (const [status, message] of [
  [
    400,
    'The edited reply or its sources are invalid. Check the content and refresh drafts before trying again.',
  ],
  [
    401,
    'Your session could not be verified. Please sign out and sign in again.',
  ],
  [403, 'You do not have permission to edit this reply draft.'],
  [
    404,
    'The claim or draft could not be found in your permitted scope. Refresh drafts.',
  ],
  [
    409,
    'The claim or draft changed. Refresh drafts before editing again. Outdated drafts must be regenerated.',
  ],
  [
    503,
    'Unable to confirm the reply draft was saved. Refresh drafts before trying again.',
  ],
] as const) {
  test(`reports edit HTTP ${status} and requires refresh before retrying`, async ({
    page,
  }) => {
    let calls = 0;
    await page.route(editEndpoint, (route) => {
      calls++;
      return route.fulfill({ status });
    });
    await openEditor(page);
    await form(page).getByRole('button', { name: 'Save changes' }).click();
    await expect(form(page).getByRole('alert')).toHaveText(message);
    await expect(
      form(page).getByRole('button', { name: 'Save changes' }),
    ).toBeDisabled();
    expect(calls).toBe(1);
    await form(page)
      .getByRole('button', { name: 'Refresh before editing again' })
      .click();
    await expect(form(page)).toHaveCount(0);
    await panel(page)
      .getByRole('button', { name: 'Edit draft', exact: true })
      .click();
    await expect(
      form(page).getByRole('button', { name: 'Save changes' }),
    ).toBeEnabled();
    expect(calls).toBe(1);
  });
}

test('disables editing for outdated drafts', async ({ page }) => {
  await page.route(listEndpoint, (route) =>
    route.fulfill({ json: [{ ...listed, isOutdated: true }] }),
  );
  await page.goto('/');
  await expect(
    panel(page).getByRole('button', { name: 'Edit draft', exact: true }),
  ).toBeDisabled();
  await expect(
    panel(page).getByText('Outdated — regenerate before review'),
  ).toBeVisible();
});

for (const action of [
  'Change claim',
  'Change session',
  'Close drafts',
  'Sign out',
]) {
  test(`ignores a late edit response after ${action}`, async ({ page }) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    await page.route(editEndpoint, async (route) => {
      calls++;
      await gate;
      await route.fulfill({ json: { ...draft, version: 2 } }).catch(() => {});
    });
    await openEditor(page);
    await form(page).getByRole('button', { name: 'Save changes' }).click();
    await expect.poll(() => calls).toBe(1);
    await page.getByRole('button', { name: action, exact: true }).click();
    release();
    await expect(
      page.getByText('Changes saved. This draft requires review.'),
    ).toHaveCount(0);
    await expect(form(page)).toHaveCount(0);
  });
}
