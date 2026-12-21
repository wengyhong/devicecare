import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

type Call = {
  claimId: string;
  attachmentId: string;
  token: string;
  signal: AbortSignal;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
};
type TestWindow = { photoCalls: Call[] };
const ready = {
  status: 'ready',
  data: {
    url: 'https://example.invalid/photo?token=fictional',
    expiresInSeconds: 60,
  },
};

async function start(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'View photo', exact: true }).click();
  await expect(page.getByLabel('Photo access state')).toHaveText(
    '{"status":"checking"}',
  );
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as TestWindow).photoCalls.length),
    )
    .toBe(1);
}

async function complete(page: Page, value: unknown) {
  await page.evaluate((value) => {
    const call = (window as unknown as TestWindow).photoCalls.at(-1);
    if (!call) throw new Error('Expected a photo request');
    call.resolve(value);
  }, value);
}

test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/photo-access-hook-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path.replace(/^\/+/, '')}`)};`,
    }),
  );
  // Intentionally ignore abort in this dependency: the hook must reject stale results itself.
  await page.route('**/src/attachments/get-photo-access-url.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `window.photoCalls = [];
      export function getPhotoAccessUrl(claimId, attachmentId, token, signal) {
        return new Promise((resolve, reject) => window.photoCalls.push({ claimId, attachmentId, token, signal, resolve, reject }));
      }`,
    }),
  );
});

test('stays idle without requesting a URL until a photo is selected', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByLabel('Photo access state')).toHaveText(
    '{"status":"idle"}',
  );
  expect(
    await page.evaluate(
      () => (window as unknown as TestWindow).photoCalls.length,
    ),
  ).toBe(0);
});

test('passes both IDs, token, and signal and returns the URL only after completion', async ({
  page,
}) => {
  await start(page);
  expect(
    await page.evaluate(() => {
      const call = (window as unknown as TestWindow).photoCalls[0];
      return {
        claimId: call.claimId,
        attachmentId: call.attachmentId,
        token: call.token,
        aborted: call.signal.aborted,
      };
    }),
  ).toEqual({
    claimId: 'fictional-claim',
    attachmentId: 'fictional-photo',
    token: 'fictional-token',
    aborted: false,
  });
  await complete(page, ready);
  await expect(page.getByLabel('Photo access state')).toHaveText(
    JSON.stringify(ready),
  );
});

for (const status of ['invalid', 'unauthenticated', 'forbidden', 'not_found']) {
  test(`preserves the ${status} result`, async ({ page }) => {
    await start(page);
    await complete(page, { status });
    await expect(page.getByLabel('Photo access state')).toHaveText(
      JSON.stringify({ status }),
    );
  });
}

test('converts unexpected failures to a generic message without leaking details', async ({
  page,
}) => {
  await start(page);
  await page.evaluate(() =>
    (window as unknown as TestWindow).photoCalls[0].reject(
      new Error('Fictional private provider details'),
    ),
  );
  await expect(page.getByLabel('Photo access state')).toHaveText(
    '{"status":"error","message":"Unable to load photo. Please try again."}',
  );
});

test('refresh requests a fresh URL and hides the previous result while checking', async ({
  page,
}) => {
  await start(page);
  await complete(page, ready);
  await expect(page.getByLabel('Photo access state')).toHaveText(
    JSON.stringify(ready),
  );
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByLabel('Photo access state')).toHaveText(
    '{"status":"checking"}',
  );
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as TestWindow).photoCalls.length),
    )
    .toBe(2);
  expect(
    await page.evaluate(
      () => (window as unknown as TestWindow).photoCalls[0].signal.aborted,
    ),
  ).toBe(true);
  const renewed = {
    ...ready,
    data: { ...ready.data, url: 'https://example.invalid/photo?token=renewed' },
  };
  await complete(page, renewed);
  await expect(page.getByLabel('Photo access state')).toHaveText(
    JSON.stringify(renewed),
  );
});

for (const [button, status] of [
  ['Clear token', 'signed_out'],
  ['Clear claim', 'idle'],
  ['Clear photo', 'idle'],
] as const) {
  test(`${button} removes the URL without requesting another`, async ({
    page,
  }) => {
    await start(page);
    await complete(page, ready);
    await expect(page.getByLabel('Photo access state')).toHaveText(
      JSON.stringify(ready),
    );
    await page.getByRole('button', { name: button, exact: true }).click();
    await expect(page.getByLabel('Photo access state')).toHaveText(
      JSON.stringify({ status }),
    );
    expect(
      await page.evaluate(() => {
        const calls = (window as unknown as TestWindow).photoCalls;
        return { count: calls.length, aborted: calls[0].signal.aborted };
      }),
    ).toEqual({ count: 1, aborted: true });
  });
}

for (const [button, field, expected] of [
  ['Change token', 'token', 'fictional-new-token'],
  ['Change claim', 'claimId', 'fictional-new-claim'],
  ['Change photo', 'attachmentId', 'fictional-new-photo'],
] as const) {
  test(`${button} ignores a late URL from the previous request`, async ({
    page,
  }) => {
    await start(page);
    await page.getByRole('button', { name: button, exact: true }).click();
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as TestWindow).photoCalls.length,
        ),
      )
      .toBe(2);
    expect(
      await page.evaluate(
        (field) => (window as unknown as TestWindow).photoCalls[1][field],
        field,
      ),
    ).toBe(expected);
    await complete(page, ready);
    await expect(page.getByLabel('Photo access state')).toHaveText(
      JSON.stringify(ready),
    );
    expect(
      await page.evaluate(() => {
        const old = (window as unknown as TestWindow).photoCalls[0];
        old.resolve({
          status: 'ready',
          data: { url: 'https://example.invalid/stale', expiresInSeconds: 60 },
        });
        return old.signal.aborted;
      }),
    ).toBe(true);
    await expect(page.getByLabel('Photo access state')).toHaveText(
      JSON.stringify(ready),
    );
  });
}

test('ignores late rejection from an aborted request after a new request succeeds', async ({
  page,
}) => {
  await start(page);
  await page.getByRole('button', { name: 'Change photo', exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as TestWindow).photoCalls.length),
    )
    .toBe(2);
  await complete(page, ready);
  await expect(page.getByLabel('Photo access state')).toHaveText(
    JSON.stringify(ready),
  );
  await page.evaluate(() =>
    (window as unknown as TestWindow).photoCalls[0].reject(
      new Error('Fictional late failure'),
    ),
  );
  await expect(page.getByLabel('Photo access state')).toHaveText(
    JSON.stringify(ready),
  );
});

test('aborts on unmount and ignores a subsequent failure', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Unmount', exact: true }).click();
  await expect(page.getByLabel('Photo access state')).toHaveCount(0);
  expect(
    await page.evaluate(() => {
      const call = (window as unknown as TestWindow).photoCalls[0];
      call.reject(new Error('Fictional cancellation failure'));
      return call.signal.aborted;
    }),
  ).toBe(true);
});
