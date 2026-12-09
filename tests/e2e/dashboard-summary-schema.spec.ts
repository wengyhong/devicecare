import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const empty = {
  generatedAt: '2026-12-09T12:00:00.000Z',
  assessmentSlaHours: 48,
  openClaims: 0,
  claimsByStatus: {
    SUBMITTED: 0,
    ASSESSMENT: 0,
    DECISION_PENDING: 0,
    ACTION_IN_PROGRESS: 0,
    RESOLVED: 0,
  },
  claimsByStore: [],
  overdueAssessments: 0,
  averageResolutionHours: null,
  workQueue: { total: 0, items: [] },
};
const item = {
  id: '11111111-1111-4111-8111-111111111111',
  type: 'WARRANTY',
  status: 'SUBMITTED',
  createdAt: empty.generatedAt,
  serialNumber: 'FICTIONAL-001',
  storeCode: '001',
  storeName: 'Fictional Store',
};
const store = {
  storeId: '22222222-2222-4222-8222-222222222222',
  code: '001',
  name: 'Fictional Store',
  count: 1,
};

async function parse(page: Page, values: unknown[]) {
  await page.goto('/');
  return page.evaluate(async (values) => {
    const path = '/src/dashboard/dashboard-summary.ts';
    const { dashboardSummarySchema } = await import(path);
    return values.map(
      (value) => dashboardSummarySchema.safeParse(value).success,
    );
  }, values);
}

test('accepts an empty summary and zero or fractional resolution averages', async ({
  page,
}) => {
  const values = [null, 0, 3.5].map((averageResolutionHours) => ({
    ...empty,
    averageResolutionHours,
  }));
  expect(await parse(page, values)).toEqual([true, true, true]);
});

test('accepts SLA endpoints and a ten-item preview with a larger total', async ({
  page,
}) => {
  const values = [1, 8760].map((assessmentSlaHours) => ({
    ...empty,
    assessmentSlaHours,
    openClaims: 15,
    claimsByStatus: { ...empty.claimsByStatus, SUBMITTED: 15 },
    claimsByStore: [{ ...store, count: 15 }],
    workQueue: { total: 15, items: Array.from({ length: 10 }, () => item) },
  }));
  expect(await parse(page, values)).toEqual([true, true]);
});

test('requires all five status counts and rejects unknown statuses', async ({
  page,
}) => {
  const values = Object.keys(empty.claimsByStatus).map((missing) => ({
    ...empty,
    claimsByStatus: Object.fromEntries(
      Object.entries(empty.claimsByStatus).filter(([key]) => key !== missing),
    ),
  }));
  const unknown = {
    ...empty,
    claimsByStatus: { ...empty.claimsByStatus, REJECTED: 0 },
  };
  expect(await parse(page, [...values, unknown])).toEqual(Array(6).fill(false));
});

test('rejects invalid count, SLA, and average values without coercing strings', async ({
  page,
}) => {
  const values: unknown[] = [];
  for (const value of [-1, 0.5, '1', null]) {
    values.push(
      { ...empty, openClaims: value },
      { ...empty, overdueAssessments: value },
    );
    values.push({
      ...empty,
      claimsByStatus: { ...empty.claimsByStatus, SUBMITTED: value },
    });
    values.push({ ...empty, workQueue: { total: value, items: [] } });
  }
  for (const value of [0, -1, 1.5, 8761, '48', null]) {
    values.push({ ...empty, assessmentSlaHours: value });
  }
  for (const value of [-1, '3.5']) {
    values.push({ ...empty, averageResolutionHours: value });
  }
  expect(await parse(page, values)).toEqual(values.map(() => false));
});

test('rejects invalid store groups, oversized previews, and malformed queue items', async ({
  page,
}) => {
  const values = [
    ...[0, -1, 1.5, '1'].map((count) => ({
      ...empty,
      claimsByStore: [{ ...store, count }],
    })),
    { ...empty, claimsByStore: [{ ...store, storeId: 'invalid' }] },
    {
      ...empty,
      workQueue: { total: 11, items: Array.from({ length: 11 }, () => item) },
    },
    {
      ...empty,
      workQueue: { total: 1, items: [{ ...item, status: 'UNKNOWN' }] },
    },
  ];
  expect(await parse(page, values)).toEqual(values.map(() => false));
});

test('rejects missing top-level fields and malformed response shapes', async ({
  page,
}) => {
  const missing = Object.keys(empty).map((field) =>
    Object.fromEntries(Object.entries(empty).filter(([key]) => key !== field)),
  );
  const values = [
    null,
    [],
    'invalid',
    {},
    ...missing,
    { ...empty, generatedAt: '2026-12-09' },
  ];
  expect(await parse(page, values)).toEqual(values.map(() => false));
});
