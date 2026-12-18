import type { Page } from '@playwright/test';
import {
  test,
  expect,
  signIn,
  fictionalClaimDetails,
  fictionalClaimHistory,
  fictionalClaimList,
} from './helpers/auth-mock.js';

const entry = fictionalClaimHistory[0];

for (const width of [375, 1280]) {
  test(`history cards wrap long changes at ${width}px`, async ({
    page,
    services,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    services.getClaimHistory = (route) =>
      route.fulfill({
        json: [
          {
            ...entry,
            changes: {
              findings: 'Fictional inspection notes. '.repeat(35),
              assignedAssessorId: 'a'.repeat(160),
            },
          },
        ],
      });
    await open(page);
    const region = history(page);
    await region.getByText('Recorded changes', { exact: true }).click();
    await expect(region.getByRole('term')).toHaveText([
      'Findings',
      'Assigned assessor reference',
    ]);
    const card = region.getByRole('listitem');
    expect(
      await card.evaluate(
        (element) => element.scrollWidth <= element.clientWidth + 1,
      ),
    ).toBe(true);
    await region.screenshot({
      path: testInfo.outputPath(`history-${width}.png`),
    });
  });
}
function history(page: Page) {
  return page.getByRole('region', { name: 'Claim history', exact: true });
}
function details(page: Page) {
  return page.getByRole('region', { name: 'Claim details', exact: true });
}
async function open(page: Page) {
  await signIn(page, '/claims');
  await page
    .getByRole('region', { name: 'Claims', exact: true })
    .getByRole('button', { name: fictionalClaimDetails.id, exact: true })
    .click();
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

test('loads ordered audit events after opening details with the session token', async ({
  page,
  services,
}) => {
  await open(page);
  await expect(
    history(page).getByRole('list', { name: 'History events' }),
  ).toBeVisible();
  await expect(
    history(page).getByRole('heading', {
      name: 'Claim submitted',
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    history(page).getByText('By Fictional Store Staff', { exact: true }),
  ).toBeVisible();
  await expect(
    history(page).getByText('Initial status → Submitted', { exact: true }),
  ).toBeVisible();
  await expect(history(page).locator('time')).toHaveAttribute(
    'datetime',
    entry.createdAt,
  );
  expect(services.claimHistoryCalls.length).toBeGreaterThan(0);
  expect(
    services.claimHistoryCalls.every(
      (call) =>
        call.url ===
          `http://127.0.0.1:3002/api/claims/${fictionalClaimDetails.id}/history` &&
        call.authorization === `Bearer ${services.session.access_token}` &&
        call.method === 'GET',
    ),
  ).toBe(true);
  /* Requests can be started and cancelled twice on a Strict Mode mount. */
  expect(services.claimHistoryCalls).toContainEqual({
    url: `http://127.0.0.1:3002/api/claims/${fictionalClaimDetails.id}/history`,
    authorization: `Bearer ${services.session.access_token}`,
    method: 'GET',
  });
  await history(page).getByText('Recorded changes', { exact: true }).click();
  await expect(history(page).getByRole('term')).toContainText([
    'Policy version',
    'Eligibility checked on',
    'Purchase date',
    'Warranty months',
    'Return window (days)',
  ]);
  await expect(history(page).getByRole('definition')).toContainText([
    'v1',
    '2026-12-03',
    '2026-12-02',
    '12',
    '14',
  ]);
});

test('shows newest history first using the server version order', async ({
  page,
  services,
}) => {
  const second = {
    ...entry,
    id: '88888888-8888-4888-8888-888888888888',
    claimVersion: 2,
    action: 'ASSESSMENT_STARTED',
    fromStatus: 'SUBMITTED',
    toStatus: 'ASSESSMENT',
    actor: { ...entry.actor, displayName: 'Fictional Assessor' },
  };
  services.getClaimHistory = (route) =>
    route.fulfill({ json: [second, entry] });
  await open(page);
  await expect(history(page).getByRole('heading', { level: 4 })).toHaveText([
    'Assessment started',
    'Claim submitted',
  ]);
  await expect(
    history(page).getByText('Submitted → Assessment', { exact: true }),
  ).toBeVisible();
  await expect(
    history(page).getByText('By Fictional Assessor', { exact: true }),
  ).toBeVisible();
});

test('shows an empty history separately from a missing claim', async ({
  page,
  services,
}) => {
  services.getClaimHistory = (route) => route.fulfill({ json: [] });
  await open(page);
  await expect(history(page).getByRole('status')).toHaveText(
    'No history recorded.',
  );
  await expect(details(page).getByRole('definition').first()).toHaveText(
    fictionalClaimDetails.id,
  );
});

test('shows history loading independently of the loaded claim and disables refresh', async ({
  page,
  services,
}) => {
  const gate = deferred();
  services.getClaimHistory = async (route) => {
    await gate.promise;
    await route.fulfill({ json: fictionalClaimHistory });
  };
  try {
    await open(page);
    await expect(history(page).getByRole('status')).toHaveText(
      'Loading claim history…',
    );
    await expect(
      history(page).getByRole('button', { name: 'Refresh history' }),
    ).toBeDisabled();
    await expect(details(page).getByRole('definition').first()).toHaveText(
      fictionalClaimDetails.id,
    );
  } finally {
    gate.resolve();
  }
  await expect(history(page).getByRole('list')).toBeVisible();
});

for (const [status, message] of [
  [400, 'The claim ID is invalid.'],
  [
    401,
    'Your session could not be verified. Please sign out and sign in again.',
  ],
  [403, 'You do not have permission to view this claim history.'],
  [404, 'No claim was found in your permitted scope.'],
  [500, 'Unable to load claim history. Please try again.'],
  [503, 'Unable to load claim history. Please try again.'],
] as const) {
  test(`handles history ${status} without losing the claim details`, async ({
    page,
    services,
  }) => {
    services.getClaimHistory = (route) => route.fulfill({ status });
    await open(page);
    await expect(history(page).getByRole('alert')).toHaveText(message);
    await expect(history(page).getByRole('list')).toHaveCount(0);
    await expect(details(page).getByRole('definition').first()).toHaveText(
      fictionalClaimDetails.id,
    );
  });
}

for (const failure of ['network', 'JSON', 'schema']) {
  test(`handles a history ${failure} failure and permits an explicit retry`, async ({
    page,
    services,
  }) => {
    services.getClaimHistory = (route) => {
      if (failure === 'network') return route.abort('failed');
      if (failure === 'JSON')
        return route.fulfill({ contentType: 'application/json', body: '{' });
      return route.fulfill({ json: [{ ...entry, action: 'UNKNOWN' }] });
    };
    await open(page);
    await expect(history(page).getByRole('alert')).toHaveText(
      'Unable to load claim history. Please try again.',
    );
    const initialCalls = services.claimHistoryCalls.length;
    services.getClaimHistory = (route) =>
      route.fulfill({ json: fictionalClaimHistory });
    await history(page)
      .getByRole('button', { name: 'Refresh history' })
      .click();
    await expect(history(page).getByRole('list')).toBeVisible();
    await expect(history(page).getByRole('alert')).toHaveCount(0);
    expect(services.claimHistoryCalls).toHaveLength(initialCalls + 1);
  });
}

test('refreshes history without refetching the details', async ({
  page,
  services,
}) => {
  await open(page);
  await expect(history(page).getByRole('list')).toBeVisible();
  const reads = services.claimDetailCalls.length;
  services.getClaimHistory = (route) => route.fulfill({ json: [] });
  await history(page).getByRole('button', { name: 'Refresh history' }).click();
  await expect(
    history(page).getByText('No history recorded.', { exact: true }),
  ).toBeVisible();
  expect(services.claimDetailCalls).toHaveLength(reads);
});

test('renders notes and structured changes as escaped text, including prototype-named keys', async ({
  page,
  services,
}) => {
  const note = '<img src=x onerror="alert(1)">\nFictional note';
  services.getClaimHistory = (route) =>
    route.fulfill({
      json: [
        {
          ...entry,
          changes: {
            description: note,
            toString: 'Recorded text',
            nested: { enabled: true, count: 2 },
            flag: false,
            previous: null,
          },
        },
      ],
    });
  await open(page);
  await history(page).getByText('Recorded changes', { exact: true }).click();
  await expect(history(page).getByRole('definition').first()).toHaveText(note);
  await expect(history(page).getByRole('definition').first()).toHaveCSS(
    'white-space',
    'pre-wrap',
  );
  await expect(
    history(page).getByText('Recorded text', { exact: true }),
  ).toBeVisible();
  await expect(history(page).getByRole('definition')).toContainText([
    'No',
    'None',
  ]);
  await expect(history(page).locator('img')).toHaveCount(0);
});

test('discarded history for a previous claim cannot replace the selected claim history', async ({
  page,
  services,
}) => {
  const secondId = '88888888-8888-4888-8888-888888888888';
  services.getClaims = (route) =>
    route.fulfill({
      json: {
        ...fictionalClaimList,
        total: 2,
        items: [
          fictionalClaimList.items[0],
          { ...fictionalClaimList.items[0], id: secondId },
        ],
      },
    });
  services.getClaimDetails = (route) =>
    route.fulfill({
      json: {
        ...fictionalClaimDetails,
        id: new URL(route.request().url()).pathname.split('/').at(-1),
      },
    });
  const gate = deferred();
  let completed = 0;
  services.getClaimHistory = async (route) => {
    if (route.request().url().includes(fictionalClaimDetails.id)) {
      await gate.promise;
      await route.fulfill({ json: fictionalClaimHistory });
      completed++;
    } else
      await route.fulfill({
        json: [
          {
            ...entry,
            actor: { ...entry.actor, displayName: 'Second Claim Actor' },
          },
        ],
      });
  };
  try {
    await open(page);
    await expect(history(page).getByRole('status')).toHaveText(
      'Loading claim history…',
    );
    await expect
      .poll(() => services.claimHistoryCalls.length)
      .toBeGreaterThan(0);
    await page.getByRole('link', { name: 'Claims', exact: true }).click();
    await page
      .getByRole('region', { name: 'Claims', exact: true })
      .getByRole('button', { name: secondId, exact: true })
      .click();
    await expect(
      history(page).getByText('By Second Claim Actor', { exact: true }),
    ).toBeVisible();
  } finally {
    gate.resolve();
  }
  await expect.poll(() => completed).toBeGreaterThan(0);
  await expect(
    history(page).getByText('By Second Claim Actor', { exact: true }),
  ).toBeVisible();
});

for (const action of ['close', 'sign out']) {
  test(`a late history response cannot reopen the panel after ${action}`, async ({
    page,
    services,
  }) => {
    const gate = deferred();
    let completed = 0;
    services.getClaimHistory = async (route) => {
      await gate.promise;
      await route.fulfill({ json: fictionalClaimHistory });
      completed++;
    };
    try {
      await open(page);
      await expect(history(page).getByRole('status')).toHaveText(
        'Loading claim history…',
      );
      await expect
        .poll(() => services.claimHistoryCalls.length)
        .toBeGreaterThan(0);
      if (action === 'close')
        await details(page)
          .getByRole('button', { name: 'Back from claim details' })
          .click();
      else
        await page
          .getByRole('button', { name: 'Sign out', exact: true })
          .click();
      await expect(history(page)).toHaveCount(0);
    } finally {
      gate.resolve();
    }
    await expect.poll(() => completed).toBeGreaterThan(0);
    await expect(history(page)).toHaveCount(0);
  });
}
