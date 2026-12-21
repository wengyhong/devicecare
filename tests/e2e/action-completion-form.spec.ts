import { resolve } from 'node:path';
import type { Page, Route } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const claimId = '11111111-1111-4111-8111-111111111111';
const completionDetails =
  'Fictional repair completed.\nDevice tested successfully.';
const url = `http://127.0.0.1:3002/api/claims/${claimId}/action/complete`;
const claim = {
  id: claimId,
  status: 'RESOLVED',
  version: 5,
  resolvedAt: '2026-12-04T04:00:00.123Z',
};
test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/action-completion-form-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path.replace(/^\/+/, '')}`)};`,
    }),
  );
});

async function mockCompletion(
  page: Page,
  handler: (route: Route) => Promise<void> = (route) =>
    route.fulfill({ json: claim }),
) {
  const calls: {
    body: unknown;
    authorization: string | undefined;
    method: string;
  }[] = [];
  await page.route(url, async (route) => {
    const request = route.request();
    calls.push({
      body: request.postDataJSON(),
      authorization: request.headers().authorization,
      method: request.method(),
    });
    await handler(route);
  });
  return calls;
}
function form(page: Page) {
  return page.getByRole('form', { name: 'Complete repair or replacement' });
}
function button(page: Page) {
  return form(page).getByRole('button', {
    name: 'Complete action',
    exact: true,
  });
}
async function fill(page: Page, value = completionDetails) {
  await page.goto('/');
  await page.getByLabel('Completion details', { exact: true }).fill(value);
}

test('submits trimmed completion details and the viewed version once, then confirms and locks the form', async ({
  page,
}) => {
  const calls = await mockCompletion(page);
  await fill(page, ` \n${completionDetails} \t`);
  await button(page).click();
  await expect(form(page).getByRole('status')).toHaveText(
    'Action completion confirmed.',
  );
  await expect(page.getByLabel('Confirmed completions')).toHaveText('1');
  expect(calls).toEqual([
    {
      body: { expectedVersion: 4, completionDetails },
      authorization: 'Bearer fictional-completion-token',
      method: 'PATCH',
    },
  ]);
  await expect(button(page)).toBeDisabled();
  await expect(
    page.getByLabel('Completion details', { exact: true }),
  ).toBeDisabled();
  await form(page).evaluate((element: HTMLFormElement) =>
    element.requestSubmit(),
  );
  expect(calls).toHaveLength(1);
});

for (const value of ['', ' \n\t ']) {
  test(`blocks blank completionDetails ${JSON.stringify(value)} without sending a write`, async ({
    page,
  }) => {
    const calls = await mockCompletion(page);
    await fill(page, value);
    await expect(button(page)).toBeDisabled();
    await form(page).evaluate((element: HTMLFormElement) =>
      element.requestSubmit(),
    );
    expect(calls).toEqual([]);
  });
}

test('labels a required textarea with a 4000-character limit and accepts its boundary', async ({
  page,
}) => {
  const calls = await mockCompletion(page);
  await fill(page, 'x'.repeat(4000));
  const textarea = page.getByLabel('Completion details', { exact: true });
  await expect(textarea).toHaveAttribute('required', '');
  await expect(textarea).toHaveAttribute('maxlength', '4000');
  await button(page).click();
  await expect(form(page).getByRole('status')).toBeVisible();
  expect(calls[0].body).toEqual({
    expectedVersion: 4,
    completionDetails: 'x'.repeat(4000),
  });
});

test('prevents a repeated submission while pending and preserves the notes', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const calls = await mockCompletion(page, async (route) => {
    await gate;
    await route.fulfill({ status: 409 });
  });
  await fill(page);
  await button(page).click();
  await expect(form(page)).toHaveAttribute('aria-busy', 'true');
  await expect(
    page.getByLabel('Completion details', { exact: true }),
  ).toBeDisabled();
  await form(page).evaluate((element: HTMLFormElement) => {
    element.requestSubmit();
    element.requestSubmit();
  });
  release();
  await expect(form(page).getByRole('alert')).toContainText(
    'Refresh the claim',
  );
  await expect(
    page.getByLabel('Completion details', { exact: true }),
  ).toHaveValue(completionDetails);
  expect(calls).toHaveLength(1);
});

test('preserves completionDetails and permits correction after a validation error', async ({
  page,
}) => {
  let fail = true;
  const calls = await mockCompletion(page, (route) =>
    fail ? route.fulfill({ status: 400 }) : route.fulfill({ json: claim }),
  );
  await fill(page);
  await button(page).click();
  await expect(form(page).getByRole('alert')).toHaveText(
    'Check your completion details. Enter between 1 and 4,000 characters.',
  );
  await expect(
    page.getByLabel('Completion details', { exact: true }),
  ).toHaveValue(completionDetails);
  await expect(button(page)).toBeEnabled();
  await page
    .getByLabel('Completion details', { exact: true })
    .fill(`${completionDetails}\nFictional follow-up observation.`);
  fail = false;
  await button(page).click();
  await expect(form(page).getByRole('status')).toBeVisible();
  expect(calls).toHaveLength(2);
});

for (const [status, message] of [
  [401, 'Your session could not be verified. Please sign in again.'],
  [
    403,
    'Only an administrator or the assigned warehouse staff member can complete this action.',
  ],
  [
    404,
    'The claim could not be found in your permitted scope. Refresh the claim before trying again.',
  ],
  [
    409,
    'The claim has changed or the action has already been completed. Refresh the claim before trying again.',
  ],
  [
    500,
    'Unable to confirm action completion. Refresh the claim before trying again.',
  ],
  [
    503,
    'Unable to confirm action completion. Refresh the claim before trying again.',
  ],
] as const) {
  test(`handles ${status}, preserves notes and blocks further writes until refresh`, async ({
    page,
  }) => {
    const calls = await mockCompletion(page, (route) =>
      route.fulfill({ status }),
    );
    await fill(page);
    await button(page).click();
    await expect(form(page).getByRole('alert')).toHaveText(message);
    await expect(
      page.getByLabel('Completion details', { exact: true }),
    ).toHaveValue(completionDetails);
    await expect(button(page)).toBeDisabled();
    await form(page).evaluate((element: HTMLFormElement) =>
      element.requestSubmit(),
    );
    await expect(page.getByLabel('Confirmed completions')).toHaveText('0');
    expect(calls).toHaveLength(1);
  });
}

for (const failure of ['network', 'JSON', 'schema']) {
  test(`blocks automatic or repeated writes after an uncertain ${failure} outcome`, async ({
    page,
  }) => {
    const calls = await mockCompletion(page, (route) => {
      if (failure === 'network') return route.abort('failed');
      if (failure === 'JSON')
        return route.fulfill({ contentType: 'application/json', body: '{' });
      return route.fulfill({ json: { ...claim, resolvedAt: null } });
    });
    await fill(page);
    await button(page).click();
    await expect(form(page).getByRole('alert')).toHaveText(
      'Unable to confirm action completion. Refresh the claim before trying again.',
    );
    await expect(button(page)).toBeDisabled();
    await expect(
      page.getByLabel('Completion details', { exact: true }),
    ).toHaveValue(completionDetails);
    await expect(page.getByLabel('Confirmed completions')).toHaveText('0');
    expect(calls).toHaveLength(1);
  });
}

test('does not run the completion callback after the form is unmounted', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const calls = await mockCompletion(page, async (route) => {
    await gate;
    await route.fulfill({ json: claim });
  });
  await fill(page);
  await button(page).click();
  await expect.poll(() => calls.length).toBe(1);
  await page.getByRole('button', { name: 'Unmount form' }).click();
  await expect(form(page)).toHaveCount(0);
  const response = page.waitForResponse(url);
  release();
  await (await response).finished();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
  );
  await expect(page.getByLabel('Confirmed completions')).toHaveText('0');
});
