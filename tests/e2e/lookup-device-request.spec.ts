import type { Page } from '@playwright/test';
import {
  test,
  expect,
  fictionalRegisteredDevice,
} from './helpers/auth-mock.js';

// Exercise the actual Vite-served helper before the lookup UI is introduced.
// Services are mocked; these checks do not contact NestJS or Supabase.
async function lookup(page: Page, serialNumber = ' demo-123 ') {
  return page.evaluate(async (serial) => {
    const modulePath = '/src/devices/lookup-device.ts';
    const { lookupDevice } = await import(modulePath);
    try {
      return { result: await lookupDevice(serial, 'fictional-lookup-token') };
    } catch (error) {
      return {
        error: error instanceof Error ? error.name : 'Unknown error',
      };
    }
  }, serialNumber);
}

test('sends an encoded GET query and bearer token and parses a found device', async ({
  page,
  services,
}) => {
  await page.goto('/');
  expect(await lookup(page)).toEqual({
    result: { status: 'found', device: fictionalRegisteredDevice },
  });
  expect(services.lookupCalls).toHaveLength(1);
  const call = services.lookupCalls[0];
  const url = new URL(call.url);
  expect(url.origin).toBe('http://127.0.0.1:3002');
  expect(url.pathname).toBe('/api/devices/lookup');
  expect([...url.searchParams.entries()]).toEqual([
    ['serialNumber', ' demo-123 '],
  ]);
  expect(call.method).toBe('GET');
  expect(call.authorization).toBe('Bearer fictional-lookup-token');
});

test('encodes reserved characters as one serial value rather than additional parameters', async ({
  page,
  services,
}) => {
  services.lookupDevice = (route) => route.fulfill({ status: 400 });
  await page.goto('/');
  const serial = 'DEMO&role=ADMIN+#?/';
  expect(await lookup(page, serial)).toEqual({ result: { status: 'invalid' } });
  expect([
    ...new URL(services.lookupCalls[0].url).searchParams.entries(),
  ]).toEqual([['serialNumber', serial]]);
});

for (const [status, expected] of [
  [400, 'invalid'],
  [401, 'unauthenticated'],
  [403, 'forbidden'],
  [404, 'not_found'],
] as const) {
  test(`maps ${status} to ${expected} without requiring a JSON body`, async ({
    page,
    services,
  }) => {
    services.lookupDevice = (route) =>
      route.fulfill({ status, body: 'not JSON' });
    await page.goto('/');
    expect(await lookup(page)).toEqual({ result: { status: expected } });
    expect(services.lookupCalls).toHaveLength(1);
  });
}

for (const status of [201, 204, 409, 429, 500, 503]) {
  test(`rejects unexpected status ${status} without automatic retry`, async ({
    page,
    services,
  }) => {
    services.lookupDevice = (route) => route.fulfill({ status });
    await page.goto('/');
    expect(await lookup(page)).toEqual({ error: 'Error' });
    expect(services.lookupCalls).toHaveLength(1);
  });
}

for (const { name, body } of [
  { name: 'null body', body: null },
  {
    name: 'missing purchase',
    body: { ...fictionalRegisteredDevice, purchase: null },
  },
  {
    name: 'invalid UUID',
    body: { ...fictionalRegisteredDevice, id: 'invalid' },
  },
  {
    name: 'noncanonical serial',
    body: { ...fictionalRegisteredDevice, serialNumber: 'demo-123' },
  },
  {
    name: 'timestamp instead of date',
    body: {
      ...fictionalRegisteredDevice,
      purchase: {
        ...fictionalRegisteredDevice.purchase,
        purchasedOn: '2026-12-02T00:00:00Z',
      },
    },
  },
  {
    name: 'string warranty',
    body: {
      ...fictionalRegisteredDevice,
      purchase: { ...fictionalRegisteredDevice.purchase, warrantyMonths: '12' },
    },
  },
]) {
  test(`rejects a 200 response with ${name}`, async ({ page, services }) => {
    services.lookupDevice = (route) => route.fulfill({ json: body });
    await page.goto('/');
    expect(await lookup(page)).toEqual({ error: 'ZodError' });
  });
}

test('propagates invalid JSON from a 200 response', async ({
  page,
  services,
}) => {
  services.lookupDevice = (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '{' });
  await page.goto('/');
  expect(await lookup(page)).toEqual({ error: 'SyntaxError' });
});

test('propagates network failures without automatic retry', async ({
  page,
  services,
}) => {
  services.lookupDevice = (route) => route.abort('failed');
  await page.goto('/');
  expect(await lookup(page)).toEqual({ error: 'TypeError' });
  expect(services.lookupCalls).toHaveLength(1);
});

test('passes an already aborted signal to fetch without sending a request', async ({
  page,
  services,
}) => {
  await page.goto('/');
  const outcome = await page.evaluate(async () => {
    const modulePath = '/src/devices/lookup-device.ts';
    const { lookupDevice } = await import(modulePath);
    const controller = new AbortController();
    controller.abort();
    try {
      await lookupDevice(
        'DEMO-123',
        'fictional-lookup-token',
        controller.signal,
      );
      return 'unexpected success';
    } catch (error) {
      return error instanceof Error ? error.name : 'Unknown error';
    }
  });
  expect(outcome).toBe('AbortError');
  expect(services.lookupCalls).toEqual([]);
});

test('rejects invalid API configuration before sending a request', async ({
  page,
  services,
}) => {
  await page.route('**/src/config.ts*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `
      export const apiConfiguration = { valid: false, message: 'Fictional invalid API configuration' };
      export const authConfiguration = { valid: false, message: 'Fictional disabled Auth configuration' };
    `,
    }),
  );
  await page.goto('/');
  expect(await lookup(page)).toEqual({ error: 'Error' });
  expect(services.lookupCalls).toEqual([]);
});
