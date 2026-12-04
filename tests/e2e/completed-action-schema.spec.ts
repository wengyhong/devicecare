import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const response = {
  id: '11111111-1111-4111-8111-111111111111',
  status: 'RESOLVED',
  version: 7,
  resolvedAt: '2026-12-04T04:00:00.123Z',
};

async function parse(page: Page, value: unknown) {
  await page.goto('/');
  return page.evaluate(async (value) => {
    const path = '/src/claims/completed-action.ts';
    const { completedActionSchema } = await import(path);
    const result = completedActionSchema.safeParse(value);
    return result.success
      ? { success: true, data: result.data }
      : { success: false };
  }, value);
}

test('accepts a resolved claim response and preserves its UTC instant', async ({
  page,
}) => {
  expect(await parse(page, response)).toEqual({
    success: true,
    data: response,
  });
});

for (const version of [1, 2_147_483_647]) {
  test(`accepts version boundary ${version}`, async ({ page }) => {
    const value = { ...response, version };
    expect(await parse(page, value)).toEqual({ success: true, data: value });
  });
}

for (const field of Object.keys(response)) {
  test(`requires ${field}`, async ({ page }) => {
    const value = Object.fromEntries(
      Object.entries(response).filter(([key]) => key !== field),
    );
    expect(await parse(page, value)).toEqual({ success: false });
  });
}

for (const { name, value } of [
  { name: 'invalid UUID', value: { ...response, id: 'invalid' } },
  {
    name: 'unresolved status',
    value: { ...response, status: 'ACTION_IN_PROGRESS' },
  },
  { name: 'lowercase status', value: { ...response, status: 'resolved' } },
  { name: 'zero version', value: { ...response, version: 0 } },
  { name: 'negative version', value: { ...response, version: -1 } },
  { name: 'fractional version', value: { ...response, version: 1.5 } },
  { name: 'overflow version', value: { ...response, version: 2_147_483_648 } },
  { name: 'string version', value: { ...response, version: '7' } },
  { name: 'null resolution', value: { ...response, resolvedAt: null } },
  { name: 'invalid resolution', value: { ...response, resolvedAt: 'invalid' } },
  {
    name: 'impossible date',
    value: { ...response, resolvedAt: '2026-02-30T04:00:00Z' },
  },
  {
    name: 'date without time',
    value: { ...response, resolvedAt: '2026-12-04' },
  },
  {
    name: 'timestamp without timezone',
    value: { ...response, resolvedAt: '2026-12-04T04:00:00' },
  },
  { name: 'null body', value: null },
  { name: 'array body', value: [] },
  { name: 'string body', value: 'invalid' },
]) {
  test(`rejects ${name}`, async ({ page }) => {
    expect(await parse(page, value)).toEqual({ success: false });
  });
}
