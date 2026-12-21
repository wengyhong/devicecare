import { resolve } from 'node:path';
import { test, expect } from './helpers/auth-mock.js';

const pattern = '**/api/claims/*/attachments';
const photo = {
  id: '33333333-3333-4333-8333-333333333333',
  mimeType: 'image/png',
  sizeBytes: 128,
  createdAt: '2026-12-08T04:00:00Z',
};
const ready = JSON.stringify({ status: 'ready', data: [photo] });
const failure = JSON.stringify({
  status: 'error',
  message: 'Unable to load claim photos. Please try again.',
});

test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/claim-attachments-hook-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path.replace(/^\/+/, '')}`)};`,
    }),
  );
  await page.route(pattern, (route) => route.fulfill({ json: [photo] }));
});

test('loads and validates photo metadata in Strict Mode', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByLabel('Photo state')).toHaveText(ready);
});

test('preserves an empty successful list', async ({ page }) => {
  await page.route(pattern, (route) => route.fulfill({ json: [] }));
  await page.goto('/');
  await expect(page.getByLabel('Photo state')).toHaveText(
    JSON.stringify({ status: 'ready', data: [] }),
  );
});

for (const [status, result] of [
  [400, 'invalid'],
  [401, 'unauthenticated'],
  [403, 'forbidden'],
  [404, 'not_found'],
] as const) {
  test(`preserves ${status} as ${result}`, async ({ page }) => {
    await page.route(pattern, (route) => route.fulfill({ status }));
    await page.goto('/');
    await expect(page.getByLabel('Photo state')).toHaveText(
      JSON.stringify({ status: result }),
    );
  });
}

for (const mode of ['server', 'network', 'validation'] as const) {
  test(`converts ${mode} failure to a useful error`, async ({ page }) => {
    await page.route(pattern, (route) =>
      mode === 'network'
        ? route.abort('failed')
        : mode === 'server'
          ? route.fulfill({ status: 503 })
          : route.fulfill({ json: [{}] }),
    );
    await page.goto('/');
    await expect(page.getByLabel('Photo state')).toHaveText(failure);
  });
}

test('refreshes a failed request and shows checking until it completes', async ({
  page,
}) => {
  await page.route(pattern, (route) => route.fulfill({ status: 503 }));
  await page.goto('/');
  await expect(page.getByLabel('Photo state')).toHaveText(failure);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(pattern, async (route) => {
    await gate;
    await route.fulfill({ json: [photo] });
  });
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByLabel('Photo state')).toHaveText(
    '{"status":"checking"}',
  );
  release();
  await expect(page.getByLabel('Photo state')).toHaveText(ready);
});

for (const [button, status] of [
  ['Clear token', 'signed_out'],
  ['Clear claim', 'idle'],
] as const) {
  test(`${button} hides previously loaded photos without fetching again`, async ({
    page,
  }) => {
    let calls = 0;
    await page.route(pattern, (route) => {
      calls++;
      return route.fulfill({ json: [photo] });
    });
    await page.goto('/');
    await expect(page.getByLabel('Photo state')).toHaveText(ready);
    const before = calls;
    await page.getByRole('button', { name: button, exact: true }).click();
    await expect(page.getByLabel('Photo state')).toHaveText(
      JSON.stringify({ status }),
    );
    expect(calls).toBe(before);
  });
}

for (const button of ['Change claim', 'Change token'] as const) {
  test(`${button} hides old photos while the new request loads`, async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByLabel('Photo state')).toHaveText(ready);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls: { url: string; token: string | undefined }[] = [];
    await page.route(pattern, async (route) => {
      calls.push({
        url: route.request().url(),
        token: route.request().headers().authorization,
      });
      await gate;
      await route.fulfill({ json: [] });
    });
    await page.getByRole('button', { name: button, exact: true }).click();
    await expect(page.getByLabel('Photo state')).toHaveText(
      '{"status":"checking"}',
    );
    release();
    await expect(page.getByLabel('Photo state')).toHaveText(
      '{"status":"ready","data":[]}',
    );
    expect(calls).toHaveLength(1);
    if (button === 'Change claim')
      expect(calls[0].url).toContain(
        '/22222222-2222-4222-8222-222222222222/attachments',
      );
    else expect(calls[0].token).toBe('Bearer fictional-new-token');
  });
}

test('ignores late success after the claim changes even when a dependency ignores abort', async ({
  page,
}) => {
  await page.route('**/src/attachments/get-claim-attachments.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `window.photoCalls = [];
      export function getClaimAttachments(id, token, signal) {
        return new Promise((resolve) => window.photoCalls.push({ id, signal, resolve }));
      }`,
    }),
  );
  await page.goto('/');
  await expect(page.getByLabel('Photo state')).toHaveText(
    '{"status":"checking"}',
  );
  await page.getByRole('button', { name: 'Change claim', exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const calls = (
          window as unknown as {
            photoCalls: { id: string; signal: AbortSignal }[];
          }
        ).photoCalls;
        const old = calls.filter((call) => call.id.startsWith('1111'));
        return (
          old.length > 0 &&
          old.every((call) => call.signal.aborted) &&
          calls.some(
            (call) => call.id.startsWith('2222') && !call.signal.aborted,
          )
        );
      }),
    )
    .toBe(true);
  await page.evaluate(() => {
    type Call = {
      id: string;
      signal: AbortSignal;
      resolve: (value: unknown) => void;
    };
    const calls = (window as unknown as { photoCalls: Call[] }).photoCalls;
    calls
      .filter((call) => call.id.startsWith('2222'))
      .forEach((call) => call.resolve({ status: 'ready', data: [] }));
  });
  await expect(page.getByLabel('Photo state')).toHaveText(
    '{"status":"ready","data":[]}',
  );
  const aborted = await page.evaluate((photo) => {
    type Call = {
      id: string;
      signal: AbortSignal;
      resolve: (value: unknown) => void;
    };
    const calls = (window as unknown as { photoCalls: Call[] }).photoCalls;
    const old = calls.filter((call) => call.id.startsWith('1111'));
    old.forEach((call) => call.resolve({ status: 'ready', data: [photo] }));
    return old.length > 0 && old.every((call) => call.signal.aborted);
  }, photo);
  expect(aborted).toBe(true);
  await expect(page.getByLabel('Photo state')).toHaveText(
    '{"status":"ready","data":[]}',
  );
});

test('aborts pending requests when unmounted without reporting cancellation as an error', async ({
  page,
}) => {
  await page.route('**/src/attachments/get-claim-attachments.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `window.photoSignals = [];
      export function getClaimAttachments(id, token, signal) {
        window.photoSignals.push(signal);
        return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }));
      }`,
    }),
  );
  await page.goto('/');
  await expect(page.getByLabel('Photo state')).toHaveText(
    '{"status":"checking"}',
  );
  await page.getByRole('button', { name: 'Unmount', exact: true }).click();
  await expect(page.getByLabel('Photo state')).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const signals = (window as unknown as { photoSignals: AbortSignal[] })
          .photoSignals;
        return signals.length > 0 && signals.every((signal) => signal.aborted);
      }),
    )
    .toBe(true);
});
