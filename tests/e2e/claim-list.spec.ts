import type { Page } from '@playwright/test';
import {
  test,
  expect,
  signIn,
  fictionalClaimList,
  fictionalStaff,
} from './helpers/auth-mock.js';

function panel(page: Page) {
  return page.getByRole('region', { name: 'Claims', exact: true });
}
function previous(page: Page) {
  return panel(page).getByRole('button', { name: 'Previous', exact: true });
}
function next(page: Page) {
  return panel(page).getByRole('button', { name: 'Next', exact: true });
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}
const item = fictionalClaimList.items[0];
function rows(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    ...item,
    id: `90000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    serialNumber: `LIST-${index + 1}`,
  }));
}

test('does not display or request claims while signed out', async ({
  page,
  services,
}) => {
  await page.goto('/');
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  expect(services.claimListCalls).toEqual([]);
});

for (const role of [
  'STORE_STAFF',
  'SUPPORT_STAFF',
  'WAREHOUSE_STAFF',
  'ADMIN',
]) {
  test(`displays server-returned claims for ${role} with the session token`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role } });
    await signIn(page, '/claims');
    await expect(panel(page).getByRole('table')).toBeVisible();
    await expect(panel(page).getByRole('columnheader')).toHaveText([
      'Claim ID',
      'Device serial',
      'Store',
      'Type',
      'Status',
      'Submitted',
    ]);
    await expect(panel(page).getByRole('cell')).toContainText([
      `${item.id.slice(0, 8)}…${item.id.slice(-4)}`,
      item.serialNumber,
      `${item.store.code} — ${item.store.name}`,
      'Warranty',
      'Submitted',
    ]);
    await expect(
      panel(page).getByText('Page 1 · 1 matching claims', { exact: true }),
    ).toBeVisible();
    await expect(previous(page)).toBeDisabled();
    await expect(next(page)).toBeDisabled();
    expect(services.claimListCalls.length).toBeGreaterThan(0);
    expect(
      services.claimListCalls.every(
        (call) =>
          call.authorization === `Bearer ${services.session.access_token}`,
      ),
    ).toBe(true);
    const url = new URL(services.claimListCalls.at(-1)!.url);
    expect([...url.searchParams.entries()]).toEqual([
      ['page', '1'],
      ['pageSize', '20'],
    ]);
  });
}

for (const status of [401, 403, 500]) {
  test(`does not mount the list when staff access returns ${status}`, async ({
    page,
    services,
  }) => {
    services.staff = (route) => route.fulfill({ status });
    await signIn(page, '/claims');
    await expect(
      page
        .getByRole('region', { name: 'Staff authentication' })
        .getByRole('alert'),
    ).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
    expect(services.claimListCalls).toEqual([]);
  });
}

test('shows loading with disabled pagination while allowing a new filter', async ({
  page,
  services,
}) => {
  const gate = deferred();
  services.getClaims = async (route) => {
    await gate.promise;
    await route.fulfill({ json: fictionalClaimList });
  };
  try {
    await signIn(page, '/claims');
    await expect(
      panel(page).getByText('Loading claims…', { exact: true }),
    ).toBeVisible();
    await expect(previous(page)).toBeDisabled();
    await expect(next(page)).toBeDisabled();
    await expect(panel(page).getByLabel('Claim status')).toBeEnabled();
    await expect(panel(page).getByRole('table')).toHaveCount(0);
  } finally {
    gate.resolve();
  }
  await expect(panel(page).getByRole('table')).toBeVisible();
});

test('shows an empty list message and disables both pagination buttons', async ({
  page,
  services,
}) => {
  services.getClaims = (route) =>
    route.fulfill({ json: { ...fictionalClaimList, items: [], total: 0 } });
  await signIn(page, '/claims');
  await expect(
    panel(page).getByText('No claims found.', { exact: true }),
  ).toBeVisible();
  await expect(
    panel(page).getByText('Page 1 · 0 matching claims', { exact: true }),
  ).toBeVisible();
  await expect(panel(page).getByRole('table')).toHaveCount(0);
  await expect(previous(page)).toBeDisabled();
  await expect(next(page)).toBeDisabled();
});

for (const [status, message] of [
  [400, 'The claim filters are invalid.'],
  [
    401,
    'Your session could not be verified. Please sign out and sign in again.',
  ],
  [403, 'You do not have permission to view claims.'],
  [500, 'Unable to load claims. Please try again.'],
  [503, 'Unable to load claims. Please try again.'],
] as const) {
  test(`shows the ${status} message and does not display stale rows`, async ({
    page,
    services,
  }) => {
    services.getClaims = (route) => route.fulfill({ status });
    await signIn(page, '/claims');
    await expect(panel(page).getByRole('alert')).toHaveText(message);
    await expect(panel(page).getByRole('table')).toHaveCount(0);
    await expect(previous(page)).toBeDisabled();
    await expect(next(page)).toBeDisabled();
  });
}

for (const failure of ['network', 'invalid JSON', 'malformed response']) {
  test(`handles ${failure} without displaying rows`, async ({
    page,
    services,
  }) => {
    services.getClaims = (route) => {
      if (failure === 'network') return route.abort('failed');
      if (failure === 'invalid JSON')
        return route.fulfill({ contentType: 'application/json', body: '{' });
      return route.fulfill({ json: { ...fictionalClaimList, total: '1' } });
    };
    await signIn(page, '/claims');
    await expect(panel(page).getByRole('alert')).toHaveText(
      'Unable to load claims. Please try again.',
    );
    await expect(panel(page).getByRole('table')).toHaveCount(0);
  });
}

test('renders readable labels for every status and both claim types', async ({
  page,
  services,
}) => {
  const statuses = [
    'SUBMITTED',
    'ASSESSMENT',
    'DECISION_PENDING',
    'ACTION_IN_PROGRESS',
    'RESOLVED',
  ];
  services.getClaims = (route) =>
    route.fulfill({
      json: {
        ...fictionalClaimList,
        total: 5,
        items: rows(5).map((row, index) => ({
          ...row,
          status: statuses[index],
          type: index === 0 ? 'RETURN' : 'WARRANTY',
        })),
      },
    });
  await signIn(page, '/claims');
  const tableRows = panel(page).getByRole('row');
  await expect(tableRows).toHaveCount(6);
  for (const [index, label] of [
    'Submitted',
    'Assessment',
    'Decision pending',
    'Action in progress',
    'Resolved',
  ].entries()) {
    await expect(
      tableRows
        .nth(index + 1)
        .getByRole('cell')
        .nth(4),
    ).toHaveText(label);
  }
  await expect(tableRows.nth(1).getByRole('cell').nth(3)).toHaveText('Return');
  await expect(tableRows.nth(2).getByRole('cell').nth(3)).toHaveText(
    'Warranty',
  );
});

test('navigates pages, resets to page one on status changes, and clears the filter', async ({
  page,
  services,
}) => {
  const data = rows(23);
  services.getClaims = (route) => {
    const url = new URL(route.request().url());
    const requestedPage = Number(url.searchParams.get('page'));
    const status = url.searchParams.get('status');
    const matching = status === 'RESOLVED' ? [] : data;
    return route.fulfill({
      json: {
        items: matching.slice((requestedPage - 1) * 20, requestedPage * 20),
        total: matching.length,
        page: requestedPage,
        pageSize: 20,
      },
    });
  };
  await signIn(page, '/claims');
  await expect(panel(page).getByRole('row')).toHaveCount(21);
  await expect(previous(page)).toBeDisabled();
  await expect(next(page)).toBeEnabled();
  await next(page).click();
  await expect(
    panel(page).getByText('Page 2 · 23 matching claims', { exact: true }),
  ).toBeVisible();
  await expect(panel(page).getByRole('row')).toHaveCount(4);
  await expect(next(page)).toBeDisabled();
  await expect(previous(page)).toBeEnabled();
  await previous(page).click();
  await expect(
    panel(page).getByText('Page 1 · 23 matching claims', { exact: true }),
  ).toBeVisible();
  await next(page).click();
  await expect(
    panel(page).getByText('Page 2 · 23 matching claims', { exact: true }),
  ).toBeVisible();
  await panel(page).getByLabel('Claim status').selectOption('RESOLVED');
  await expect(
    panel(page).getByText('No claims found.', { exact: true }),
  ).toBeVisible();
  const filtered = new URL(services.claimListCalls.at(-1)!.url);
  expect(filtered.searchParams.get('page')).toBe('1');
  expect(filtered.searchParams.get('status')).toBe('RESOLVED');
  await panel(page).getByLabel('Claim status').selectOption('');
  await expect(panel(page).getByRole('row')).toHaveCount(21);
  expect(
    new URL(services.claimListCalls.at(-1)!.url).searchParams.has('status'),
  ).toBe(false);
});

test('keeps Previous enabled on a page emptied by other changes', async ({
  page,
  services,
}) => {
  services.getClaims = (route) => {
    const requestedPage = Number(
      new URL(route.request().url()).searchParams.get('page'),
    );
    return route.fulfill({
      json: {
        ...fictionalClaimList,
        items: requestedPage === 1 ? [item] : [],
        total: requestedPage === 1 ? 21 : 1,
        page: requestedPage,
      },
    });
  };
  await signIn(page, '/claims');
  await expect(next(page)).toBeEnabled();
  await next(page).click();
  await expect(
    panel(page).getByText('No claims found.', { exact: true }),
  ).toBeVisible();
  await expect(previous(page)).toBeEnabled();
  await expect(next(page)).toBeDisabled();
  await previous(page).click();
  await expect(panel(page).getByRole('table')).toBeVisible();
});

test('discards an older delayed response after a filter change', async ({
  page,
  services,
}) => {
  const gate = deferred();
  let oldCompleted = 0;
  services.getClaims = async (route) => {
    const status = new URL(route.request().url()).searchParams.get('status');
    if (!status) {
      await gate.promise;
      await route.fulfill({ json: fictionalClaimList });
      oldCompleted++;
    } else
      await route.fulfill({
        json: {
          ...fictionalClaimList,
          items: [{ ...item, status: 'RESOLVED', serialNumber: 'NEW-RESULT' }],
        },
      });
  };
  try {
    await signIn(page, '/claims');
    await expect(
      panel(page).getByText('Loading claims…', { exact: true }),
    ).toBeVisible();
    await expect.poll(() => services.claimListCalls.length).toBeGreaterThan(0);
    await panel(page).getByLabel('Claim status').selectOption('RESOLVED');
    await expect(
      panel(page).getByRole('cell', { name: 'NEW-RESULT', exact: true }),
    ).toBeVisible();
  } finally {
    gate.resolve();
  }
  await expect.poll(() => oldCompleted).toBeGreaterThan(0);
  await expect(
    panel(page).getByRole('cell', { name: 'NEW-RESULT', exact: true }),
  ).toBeVisible();
  await expect(
    panel(page).getByRole('cell', { name: item.serialNumber, exact: true }),
  ).toHaveCount(0);
});

test('recovers from an error when the user changes the filter', async ({
  page,
  services,
}) => {
  services.getClaims = (route) => route.fulfill({ status: 500 });
  await signIn(page, '/claims');
  await expect(panel(page).getByRole('alert')).toBeVisible();
  services.getClaims = (route) => route.fulfill({ json: fictionalClaimList });
  await panel(page).getByLabel('Claim status').selectOption('SUBMITTED');
  await expect(panel(page).getByRole('table')).toBeVisible();
  await expect(panel(page).getByRole('alert')).toHaveCount(0);
});

test('sign-out removes a pending list and late results cannot restore it', async ({
  page,
  services,
}) => {
  const gate = deferred();
  let completed = 0;
  services.getClaims = async (route) => {
    await gate.promise;
    await route.fulfill({ json: fictionalClaimList });
    completed++;
  };
  try {
    await signIn(page, '/claims');
    await expect(
      panel(page).getByText('Loading claims…', { exact: true }),
    ).toBeVisible();
    await expect.poll(() => services.claimListCalls.length).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
  } finally {
    gate.resolve();
  }
  await expect.poll(() => completed).toBeGreaterThan(0);
  await expect(panel(page)).toHaveCount(0);
});

test.describe('Local audit timestamp display', () => {
  test.use({ timezoneId: 'Asia/Kuala_Lumpur', locale: 'en-GB' });
  test('shows the local time while retaining the exact instant in datetime', async ({
    page,
  }) => {
    await signIn(page, '/claims');
    const time = panel(page).locator('time');
    await expect(time).toHaveAttribute('datetime', item.createdAt);
    await expect(time).toContainText('12:00:00');
  });
});

test('refreshes the same query and replaces old rows with the latest response', async ({
  page,
  services,
}) => {
  await signIn(page, '/claims');
  await expect(
    panel(page).getByRole('cell', { name: item.serialNumber, exact: true }),
  ).toBeVisible();
  const before = services.claimListCalls.length;
  services.getClaims = (route) =>
    route.fulfill({
      json: {
        ...fictionalClaimList,
        items: [{ ...item, serialNumber: 'REFRESHED-123' }],
      },
    });
  await panel(page)
    .getByRole('button', { name: 'Refresh claims', exact: true })
    .click();
  await expect(
    panel(page).getByRole('cell', { name: 'REFRESHED-123', exact: true }),
  ).toBeVisible();
  expect(services.claimListCalls).toHaveLength(before + 1);
  expect(services.claimListCalls.at(-1)!.url).toBe(
    services.claimListCalls[before - 1].url,
  );
  await expect(
    panel(page).getByRole('cell', { name: item.serialNumber, exact: true }),
  ).toHaveCount(0);
});

test('preserves the selected status and page when refreshing', async ({
  page,
  services,
}) => {
  services.getClaims = (route) => {
    const url = new URL(route.request().url());
    return route.fulfill({
      json: {
        ...fictionalClaimList,
        total: 40,
        page: Number(url.searchParams.get('page')),
      },
    });
  };
  await signIn(page, '/claims');
  await expect(panel(page).getByRole('table')).toBeVisible();
  await panel(page).getByLabel('Claim status').selectOption('SUBMITTED');
  await expect(panel(page).getByRole('table')).toBeVisible();
  await next(page).click();
  await expect(
    panel(page).getByText('Page 2 · 40 matching claims', { exact: true }),
  ).toBeVisible();
  const before = services.claimListCalls.length;
  await panel(page)
    .getByRole('button', { name: 'Refresh claims', exact: true })
    .click();
  await expect(
    panel(page).getByText('Page 2 · 40 matching claims', { exact: true }),
  ).toBeVisible();
  expect(services.claimListCalls).toHaveLength(before + 1);
  const url = new URL(services.claimListCalls.at(-1)!.url);
  expect([...url.searchParams.entries()]).toEqual([
    ['page', '2'],
    ['pageSize', '20'],
    ['status', 'SUBMITTED'],
  ]);
  await expect(panel(page).getByLabel('Claim status')).toHaveValue('SUBMITTED');
});

test('refresh retries the unchanged query after an error', async ({
  page,
  services,
}) => {
  services.getClaims = (route) => route.fulfill({ status: 500 });
  await signIn(page, '/claims');
  await expect(panel(page).getByRole('alert')).toHaveText(
    'Unable to load claims. Please try again.',
  );
  const before = services.claimListCalls.length;
  services.getClaims = (route) => route.fulfill({ json: fictionalClaimList });
  await panel(page)
    .getByRole('button', { name: 'Refresh claims', exact: true })
    .click();
  await expect(panel(page).getByRole('table')).toBeVisible();
  await expect(panel(page).getByRole('alert')).toHaveCount(0);
  expect(services.claimListCalls).toHaveLength(before + 1);
});

test('clears old rows and disables refresh and pagination during a pending refresh', async ({
  page,
  services,
}) => {
  await signIn(page, '/claims');
  await expect(panel(page).getByRole('table')).toBeVisible();
  const gate = deferred();
  services.getClaims = async (route) => {
    await gate.promise;
    await route.fulfill({ json: fictionalClaimList });
  };
  try {
    await panel(page)
      .getByRole('button', { name: 'Refresh claims', exact: true })
      .click();
    await expect(
      panel(page).getByText('Loading claims…', { exact: true }),
    ).toBeVisible();
    await expect(panel(page).getByRole('table')).toHaveCount(0);
    await expect(
      panel(page).getByRole('button', { name: 'Refresh claims', exact: true }),
    ).toBeDisabled();
    await expect(previous(page)).toBeDisabled();
    await expect(next(page)).toBeDisabled();
    await expect(panel(page).getByLabel('Claim status')).toBeEnabled();
  } finally {
    gate.resolve();
  }
  await expect(panel(page).getByRole('table')).toBeVisible();
  await expect(
    panel(page).getByRole('button', { name: 'Refresh claims', exact: true }),
  ).toBeEnabled();
});
