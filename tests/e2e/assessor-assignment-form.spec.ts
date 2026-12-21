import { resolve } from 'node:path';
import type { Page, Route } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const claimId = '11111111-1111-4111-8111-111111111111';
const assessor = {
  id: '22222222-2222-4222-8222-222222222222',
  displayName: 'Fictional Warehouse Staff',
};
const assignmentUrl = `http://127.0.0.1:3002/api/claims/${claimId}/assessor`;
const directoryUrl = 'http://127.0.0.1:3002/api/claims/assignable-assessors';
const assignedClaim = {
  id: claimId,
  status: 'SUBMITTED',
  version: 4,
  assignedAssessorId: assessor.id,
};

test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/assessor-assignment-form-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path.replace(/^\/+/, '')}`)};`,
    }),
  );
  await page.route(directoryUrl, (route) =>
    route.fulfill({ json: [assessor] }),
  );
});

async function mockAssignment(
  page: Page,
  handler: (route: Route) => Promise<void> = (route) =>
    route.fulfill({ json: assignedClaim }),
) {
  const calls: {
    method: string;
    body: unknown;
    authorization: string | undefined;
  }[] = [];
  await page.route(assignmentUrl, async (route) => {
    const request = route.request();
    calls.push({
      method: request.method(),
      body: request.postDataJSON(),
      authorization: request.headers().authorization,
    });
    await handler(route);
  });
  return calls;
}

async function selectAssessor(page: Page) {
  await page.goto('/');
  await page
    .getByRole('combobox', { name: 'Warehouse assessor' })
    .selectOption(assessor.id);
}

test('sends the selected UUID and viewed version, confirms once and disables further writes', async ({
  page,
}) => {
  const calls = await mockAssignment(page);
  await selectAssessor(page);
  await page
    .getByRole('button', { name: 'Assign assessor', exact: true })
    .click();
  await expect(page.getByText('Assessor assignment confirmed.')).toBeVisible();
  await expect(page.getByLabel('Confirmed assignments')).toHaveText('1');
  expect(calls).toEqual([
    {
      method: 'PATCH',
      body: { assessorId: assessor.id, expectedVersion: 3 },
      authorization: 'Bearer fictional-assignment-token',
    },
  ]);
  await expect(page.getByRole('combobox')).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Assign assessor', exact: true }),
  ).toBeDisabled();
});

test('does not submit without a selection', async ({ page }) => {
  const calls = await mockAssignment(page);
  await page.goto('/');
  await expect(page.getByRole('combobox')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Assign assessor', exact: true }),
  ).toBeDisabled();
  await page
    .getByRole('form', { name: 'Assign warehouse assessor' })
    .evaluate((form: HTMLFormElement) => form.requestSubmit());
  expect(calls).toEqual([]);
});

test('disables controls while pending and guards against a second submission', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const calls = await mockAssignment(page, async (route) => {
    await gate;
    await route.fulfill({ json: assignedClaim });
  });
  await selectAssessor(page);
  await page
    .getByRole('button', { name: 'Assign assessor', exact: true })
    .click();
  await expect(page.getByRole('form')).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByRole('combobox')).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Assigning assessor' }),
  ).toBeDisabled();
  await page
    .getByRole('form')
    .evaluate((form: HTMLFormElement) => form.requestSubmit());
  release();
  await expect(page.getByText('Assessor assignment confirmed.')).toBeVisible();
  expect(calls).toHaveLength(1);
});

test('allows a deliberate retry after a 400 response', async ({ page }) => {
  let fail = true;
  const calls = await mockAssignment(page, (route) =>
    fail
      ? route.fulfill({ status: 400 })
      : route.fulfill({ json: assignedClaim }),
  );
  await selectAssessor(page);
  const button = page.getByRole('button', {
    name: 'Assign assessor',
    exact: true,
  });
  await button.click();
  await expect(page.getByRole('alert')).toHaveText(
    'Check your assessor selection and try again.',
  );
  await expect(button).toBeEnabled();
  fail = false;
  await button.click();
  await expect(page.getByText('Assessor assignment confirmed.')).toBeVisible();
  expect(calls).toHaveLength(2);
});

for (const [status, message] of [
  [401, 'Your session could not be verified. Please sign in again.'],
  [403, 'Only administrators can assign assessors.'],
] as const) {
  test(`explains ${status} and does not report success`, async ({ page }) => {
    const calls = await mockAssignment(page, (route) =>
      route.fulfill({ status }),
    );
    await selectAssessor(page);
    await page
      .getByRole('button', { name: 'Assign assessor', exact: true })
      .click();
    await expect(page.getByRole('alert')).toHaveText(message);
    await expect(page.getByLabel('Confirmed assignments')).toHaveText('0');
    expect(calls).toHaveLength(1);
  });
}

for (const status of [404, 409, 500, 503]) {
  test(`requires a claim refresh after ${status} and blocks another submission`, async ({
    page,
  }) => {
    const calls = await mockAssignment(page, (route) =>
      route.fulfill({ status }),
    );
    await selectAssessor(page);
    await page
      .getByRole('button', { name: 'Assign assessor', exact: true })
      .click();
    await expect(page.getByRole('alert')).toContainText(
      'Refresh the claim before trying again.',
    );
    await expect(page.getByRole('combobox')).toBeDisabled();
    await expect(
      page.getByRole('button', { name: 'Assign assessor', exact: true }),
    ).toBeDisabled();
    await page
      .getByRole('form')
      .evaluate((form: HTMLFormElement) => form.requestSubmit());
    await expect(page.getByLabel('Confirmed assignments')).toHaveText('0');
    expect(calls).toHaveLength(1);
  });
}

for (const scenario of ['network', 'malformed JSON', 'invalid schema']) {
  test(`treats ${scenario} as an uncertain outcome and blocks repeat writes`, async ({
    page,
  }) => {
    const calls = await mockAssignment(page, (route) => {
      if (scenario === 'network') return route.abort('failed');
      if (scenario === 'malformed JSON')
        return route.fulfill({ contentType: 'application/json', body: '{' });
      return route.fulfill({ json: { ...assignedClaim, version: '4' } });
    });
    await selectAssessor(page);
    await page
      .getByRole('button', { name: 'Assign assessor', exact: true })
      .click();
    await expect(page.getByRole('alert')).toHaveText(
      'Unable to confirm assessor assignment. Refresh the claim before trying again.',
    );
    await expect(
      page.getByRole('button', { name: 'Assign assessor', exact: true }),
    ).toBeDisabled();
    await expect(page.getByLabel('Confirmed assignments')).toHaveText('0');
    expect(calls).toHaveLength(1);
  });
}

test('keeps submission disabled when no eligible assessors are available', async ({
  page,
}) => {
  const calls = await mockAssignment(page);
  await page.route(directoryUrl, (route) => route.fulfill({ json: [] }));
  await page.goto('/');
  await expect(
    page.getByText('No active warehouse assessors are available.'),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Assign assessor', exact: true }),
  ).toBeDisabled();
  expect(calls).toEqual([]);
});
