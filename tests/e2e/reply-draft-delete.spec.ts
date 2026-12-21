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
      body: `import ${JSON.stringify(`/@fs/${path.replace(/^\/+/, '')}`)};`,
    }),
  );
  await page.route(endpoint, (route) =>
    route.fulfill({ json: [{ ...draft, isOutdated: false }] }),
  );
});

test('confirmation defaults to Cancel, traps focus and cancels without deleting', async ({
  page,
}) => {
  let calls = 0;
  await page.route(`${endpoint}/*`, (route) => {
    calls++;
    return route.fulfill({ status: 204 });
  });
  await page.goto('/');
  const opener = page.getByRole('button', {
    name: 'Delete draft',
    exact: true,
  });
  await opener.click();
  const modal = page.getByRole('alertdialog', { name: 'Delete draft?' });
  await expect(modal).toContainText(
    'Are you sure you want to delete this draft? This action cannot be undone.',
  );
  const cancel = modal.getByRole('button', { name: 'Cancel', exact: true });
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(
    modal.getByRole('button', { name: 'Delete draft', exact: true }),
  ).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(cancel).toBeFocused();
  await cancel.click();
  await expect(modal).toHaveCount(0);
  await expect(opener).toBeFocused();
  await opener.click();
  await page.keyboard.press('Escape');
  await expect(modal).toHaveCount(0);
  expect(calls).toBe(0);
});

for (const reviewStatus of ['PENDING_REVIEW', 'REVIEWED']) {
  test(`deletes a ${reviewStatus} draft only after confirmation and refreshes the list`, async ({
    page,
  }) => {
    let deleted = false;
    let calls = 0;
    await page.route(endpoint, (route) =>
      route.fulfill({
        json: deleted
          ? []
          : [
              {
                ...draft,
                reviewStatus,
                reviewedById:
                  reviewStatus === 'REVIEWED' ? draft.generatedById : null,
                reviewedAt:
                  reviewStatus === 'REVIEWED' ? draft.createdAt : null,
                isOutdated: true,
              },
            ],
      }),
    );
    await page.route(`${endpoint}/*`, async (route) => {
      expect(route.request().method()).toBe('DELETE');
      expect(route.request().headers().authorization).toBe(
        'Bearer fictional-drafts-token',
      );
      expect(route.request().postDataJSON()).toEqual({
        expectedVersion: draft.version,
      });
      calls++;
      deleted = true;
      await route.fulfill({ status: 204 });
    });
    await page.goto('/');
    await page
      .getByRole('button', { name: 'Delete draft', exact: true })
      .click();
    expect(calls).toBe(0);
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Delete draft', exact: true })
      .click();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(page.getByRole('article')).toHaveCount(0);
    expect(calls).toBe(1);
    await expect(page.getByLabel('Form submits')).toHaveText('0');
  });
}

test('blocks repeated deletion and cancellation while the request is pending', async ({
  page,
}) => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  await page.route(`${endpoint}/*`, async (route) => {
    calls++;
    await pending;
    await route.fulfill({ status: 204 });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Delete draft', exact: true }).click();
  const modal = page.getByRole('alertdialog');
  try {
    await modal
      .getByRole('button', { name: 'Delete draft', exact: true })
      .click();
    await expect.poll(() => calls).toBe(1);
    await expect(
      modal.getByRole('button', { name: 'Cancel', exact: true }),
    ).toBeDisabled();
    await expect(
      modal.getByRole('button', { name: 'Deleting…', exact: true }),
    ).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(modal).toBeVisible();
    expect(calls).toBe(1);
  } finally {
    release();
  }
  await expect(modal).toHaveCount(0);
});

test('a version conflict preserves the draft and requires refreshing', async ({
  page,
}) => {
  await page.route(`${endpoint}/*`, (route) =>
    route.fulfill({ status: 409, json: { message: 'Changed' } }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Delete draft', exact: true }).click();
  const modal = page.getByRole('alertdialog');
  await modal
    .getByRole('button', { name: 'Delete draft', exact: true })
    .click();
  await expect(modal.getByRole('alert')).toContainText(
    'This draft changed. Refresh drafts before deleting it.',
  );
  await expect(
    modal.getByRole('button', { name: 'Delete draft', exact: true }),
  ).toHaveCount(0);
  await modal
    .getByRole('button', { name: 'Refresh drafts', exact: true })
    .click();
  await expect(modal).toHaveCount(0);
  await expect(page.getByRole('article')).toHaveCount(1);
});

test('an uncertain failure can be retried without losing the draft', async ({
  page,
}) => {
  let calls = 0;
  await page.route(`${endpoint}/*`, (route) =>
    route.fulfill({ status: ++calls === 1 ? 503 : 204 }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Delete draft', exact: true }).click();
  const modal = page.getByRole('alertdialog');
  await modal
    .getByRole('button', { name: 'Delete draft', exact: true })
    .click();
  await expect(modal.getByRole('alert')).toContainText(
    'Unable to confirm draft deletion.',
  );
  await expect(page.getByRole('article')).toHaveCount(1);
  await modal
    .getByRole('button', { name: 'Delete draft', exact: true })
    .click();
  await expect(modal).toHaveCount(0);
  expect(calls).toBe(2);
});
