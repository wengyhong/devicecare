import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const item = {
  id: '11111111-1111-4111-8111-111111111111',
  type: 'WARRANTY',
  status: 'SUBMITTED',
  createdAt: '2026-12-09T12:00:00.000Z',
  serialNumber: 'FICTIONAL-001',
  storeCode: '001',
  storeName: 'Fictional Store',
};

async function parse(page: Page, values: unknown[]) {
  await page.goto('/');
  return page.evaluate(async (values) => {
    const path = '/src/dashboard/dashboard-summary.ts';
    const { dashboardQueueItemSchema } = await import(path);
    return values.map(
      (value) => dashboardQueueItemSchema.safeParse(value).success,
    );
  }, values);
}

test('accepts flattened queue items for both claim types and all five statuses', async ({
  page,
}) => {
  const values = ['RETURN', 'WARRANTY'].flatMap((type) =>
    [
      'SUBMITTED',
      'ASSESSMENT',
      'DECISION_PENDING',
      'ACTION_IN_PROGRESS',
      'RESOLVED',
    ].map((status) => ({ ...item, type, status })),
  );
  expect(await parse(page, values)).toEqual(values.map(() => true));
});

test('rejects malformed fields, missing flattened store fields, and invalid response shapes', async ({
  page,
}) => {
  const values = [
    null,
    [],
    'invalid',
    {},
    { ...item, id: 'invalid' },
    { ...item, type: 'REFUND' },
    { ...item, status: 'REJECTED' },
    { ...item, createdAt: '2026-12-09' },
    { ...item, serialNumber: '' },
    { ...item, serialNumber: 'x'.repeat(101) },
    { ...item, storeCode: '' },
    { ...item, storeCode: 'x'.repeat(21) },
    { ...item, storeName: '' },
    { ...item, storeName: 'x'.repeat(101) },
    {
      ...item,
      storeCode: undefined,
      storeName: undefined,
      store: { code: '001', name: 'Fictional Store' },
    },
  ];
  expect(await parse(page, values)).toEqual(values.map(() => false));
});
