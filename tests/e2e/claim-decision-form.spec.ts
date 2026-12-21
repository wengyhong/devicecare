import { resolve } from 'node:path';
import type { Page, Route } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const id = '11111111-1111-4111-8111-111111111111';
const url = `http://127.0.0.1:3002/api/claims/${id}/decision`;
const reason =
  'Fictional policy excludes accidental damage.\nRecorded fictional observation.';
const decisionFields = {
  id: '22222222-2222-4222-8222-222222222222',
  decidedById: '33333333-3333-4333-8333-333333333333',
  createdAt: '2026-12-04T04:00:00.123Z',
};
type Payload = {
  expectedVersion: number;
  outcome: string;
  rejectionReason?: string;
};
function response(payload: Payload) {
  const rejected = payload.outcome === 'REJECTION';
  return {
    id,
    status: rejected ? 'RESOLVED' : 'ACTION_IN_PROGRESS',
    version: 6,
    resolvedAt: rejected ? '2026-12-04T04:00:00.123Z' : null,
    decision: {
      ...decisionFields,
      outcome: payload.outcome,
      rejectionReason: rejected ? payload.rejectionReason : null,
    },
  };
}
async function mockDecision(
  page: Page,
  handler: (route: Route, payload: Payload) => Promise<void> = (
    route,
    payload,
  ) => route.fulfill({ status: 201, json: response(payload) }),
) {
  const calls: {
    method: string;
    authorization: string | undefined;
    body: Payload;
  }[] = [];
  await page.route(url, async (route) => {
    const request = route.request();
    const body = request.postDataJSON() as Payload;
    calls.push({
      method: request.method(),
      authorization: request.headers().authorization,
      body,
    });
    await handler(route, body);
  });
  return calls;
}
function form(page: Page) {
  return page.getByRole('form', { name: 'Record claim decision' });
}
function submit(page: Page) {
  return form(page).getByRole('button', {
    name: 'Record decision',
    exact: true,
  });
}
async function reject(page: Page, value = reason) {
  await page.goto('/');
  await form(page)
    .getByLabel('Outcome', { exact: true })
    .selectOption('REJECTION');
  await form(page).getByLabel('Rejection reason', { exact: true }).fill(value);
}

test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/claim-decision-form-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path.replace(/^\/+/, '')}`)};`,
    }),
  );
});

test('starts with Repair without explanatory copy or a rejection field', async ({
  page,
}) => {
  await page.goto('/');
  await expect(form(page).getByLabel('Outcome', { exact: true })).toHaveValue(
    'REPAIR',
  );
  await expect(
    form(page).getByLabel('Rejection reason', { exact: true }),
  ).toHaveCount(0);
  await expect(
    form(page).getByText(
      'Repair or replacement work must be completed before the claim can be resolved.',
    ),
  ).toHaveCount(0);
  await expect(submit(page)).toBeEnabled();
});

for (const outcome of ['REPAIR', 'REPLACEMENT']) {
  test(`records ${outcome} without sending a previously entered rejection reason`, async ({
    page,
  }) => {
    const calls = await mockDecision(page);
    await reject(page);
    await form(page)
      .getByLabel('Outcome', { exact: true })
      .selectOption(outcome);
    await expect(
      form(page).getByLabel('Rejection reason', { exact: true }),
    ).toHaveCount(0);
    await submit(page).click();
    await expect(form(page).getByRole('status')).toHaveText(
      'Decision recorded.',
    );
    await expect(page.getByLabel('Recorded decisions')).toHaveText('1');
    expect(calls).toEqual([
      {
        method: 'POST',
        authorization: 'Bearer fictional-decision-token',
        body: { expectedVersion: 5, outcome },
      },
    ]);
    await expect(
      form(page).getByLabel('Outcome', { exact: true }),
    ).toBeDisabled();
    await expect(submit(page)).toBeDisabled();
    await form(page).evaluate((element: HTMLFormElement) =>
      element.requestSubmit(),
    );
    expect(calls).toHaveLength(1);
  });
}

test('records Rejection with trimmed reason and explains immediate resolution', async ({
  page,
}) => {
  const calls = await mockDecision(page);
  await reject(page, ` \n${reason}\t `);
  const textarea = form(page).getByLabel('Rejection reason', { exact: true });
  await expect(textarea).toHaveAttribute('required', '');
  await expect(textarea).toHaveAttribute('maxlength', '2000');
  await expect(
    form(page).getByText('Rejection resolves this claim immediately.'),
  ).toHaveCount(0);
  await submit(page).click();
  await expect(form(page).getByRole('status')).toHaveText('Decision recorded.');
  expect(calls[0].body).toEqual({
    expectedVersion: 5,
    outcome: 'REJECTION',
    rejectionReason: reason,
  });
  await expect(textarea).toBeDisabled();
});

for (const value of ['', ' \n\t ']) {
  test(`blocks a blank rejection reason ${JSON.stringify(value)} without writing`, async ({
    page,
  }) => {
    const calls = await mockDecision(page);
    await reject(page, value);
    await expect(submit(page)).toBeDisabled();
    await form(page).evaluate((element: HTMLFormElement) =>
      element.requestSubmit(),
    );
    expect(calls).toEqual([]);
  });
}

test('accepts a reason at the maximum length', async ({ page }) => {
  const calls = await mockDecision(page);
  await reject(page, 'x'.repeat(2000));
  await submit(page).click();
  await expect(form(page).getByRole('status')).toHaveText('Decision recorded.');
  expect(calls[0].body.rejectionReason).toHaveLength(2000);
});

test('preserves the reason while switching outcomes without sending any requests', async ({
  page,
}) => {
  const calls = await mockDecision(page);
  await reject(page);
  await form(page)
    .getByLabel('Outcome', { exact: true })
    .selectOption('REPAIR');
  await form(page)
    .getByLabel('Outcome', { exact: true })
    .selectOption('REJECTION');
  await expect(
    form(page).getByLabel('Rejection reason', { exact: true }),
  ).toHaveValue(reason);
  expect(calls).toEqual([]);
});

test('blocks duplicate pending submissions and disables the selected outcome and reason', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const calls = await mockDecision(page, async (route) => {
    await gate;
    await route.fulfill({ status: 409 });
  });
  await reject(page);
  await submit(page).click();
  await expect(form(page)).toHaveAttribute('aria-busy', 'true');
  await expect(
    form(page).getByLabel('Outcome', { exact: true }),
  ).toBeDisabled();
  await expect(
    form(page).getByLabel('Rejection reason', { exact: true }),
  ).toBeDisabled();
  await form(page).evaluate((element: HTMLFormElement) => {
    element.requestSubmit();
    element.requestSubmit();
  });
  release();
  await expect(form(page).getByRole('alert')).toContainText(
    'Refresh the claim',
  );
  expect(calls).toHaveLength(1);
});

test('retains outcome and reason and allows correction after a 400 response', async ({
  page,
}) => {
  let fail = true;
  const calls = await mockDecision(page, (route, payload) =>
    fail
      ? route.fulfill({ status: 400 })
      : route.fulfill({ status: 201, json: response(payload) }),
  );
  await reject(page);
  await submit(page).click();
  await expect(form(page).getByRole('alert')).toHaveText(
    'Check the outcome and rejection reason. Rejections require between 1 and 2,000 characters.',
  );
  await expect(form(page).getByLabel('Outcome', { exact: true })).toHaveValue(
    'REJECTION',
  );
  await expect(
    form(page).getByLabel('Rejection reason', { exact: true }),
  ).toHaveValue(reason);
  await expect(submit(page)).toBeEnabled();
  await form(page)
    .getByLabel('Rejection reason', { exact: true })
    .fill(`${reason}\nAdditional fictional evidence.`);
  fail = false;
  await submit(page).click();
  await expect(form(page).getByRole('status')).toHaveText('Decision recorded.');
  expect(calls).toHaveLength(2);
});

for (const [status, message] of [
  [401, 'Your session could not be verified. Please sign in again.'],
  [403, 'Only administrators can record claim decisions.'],
  [404, 'The claim could not be found. Refresh the claim before trying again.'],
  [
    409,
    'The claim has changed or a decision has already been recorded. Refresh the claim before trying again.',
  ],
  [
    500,
    'Unable to confirm decision recording. Refresh the claim before trying again.',
  ],
  [
    503,
    'Unable to confirm decision recording. Refresh the claim before trying again.',
  ],
] as const) {
  test(`handles ${status} without losing values or allowing another write until refresh`, async ({
    page,
  }) => {
    const calls = await mockDecision(page, (route) =>
      route.fulfill({ status }),
    );
    await reject(page);
    await submit(page).click();
    await expect(form(page).getByRole('alert')).toHaveText(message);
    await expect(
      form(page).getByLabel('Rejection reason', { exact: true }),
    ).toHaveValue(reason);
    await expect(submit(page)).toBeDisabled();
    await form(page).evaluate((element: HTMLFormElement) =>
      element.requestSubmit(),
    );
    await expect(page.getByLabel('Recorded decisions')).toHaveText('0');
    expect(calls).toHaveLength(1);
  });
}

for (const failure of ['network', 'JSON', 'inconsistent response']) {
  test(`treats ${failure} as an uncertain outcome and blocks repeat writes`, async ({
    page,
  }) => {
    const calls = await mockDecision(page, (route, payload) => {
      if (failure === 'network') return route.abort('failed');
      if (failure === 'JSON')
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: '{',
        });
      return route.fulfill({
        status: 201,
        json: { ...response(payload), resolvedAt: null },
      });
    });
    await reject(page);
    await submit(page).click();
    await expect(form(page).getByRole('alert')).toHaveText(
      'Unable to confirm decision recording. Refresh the claim before trying again.',
    );
    await expect(submit(page)).toBeDisabled();
    await expect(page.getByLabel('Recorded decisions')).toHaveText('0');
    expect(calls).toHaveLength(1);
  });
}

test('does not run the recorded callback after unmounting during a pending request', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const calls = await mockDecision(page, async (route, payload) => {
    await gate;
    await route.fulfill({ status: 201, json: response(payload) });
  });
  await reject(page);
  await submit(page).click();
  await expect.poll(() => calls.length).toBe(1);
  await page.getByRole('button', { name: 'Unmount form' }).click();
  await expect(form(page)).toHaveCount(0);
  const done = page.waitForResponse(url);
  release();
  await (await done).finished();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
  );
  await expect(page.getByLabel('Recorded decisions')).toHaveText('0');
});
