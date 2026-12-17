import type { Page } from '@playwright/test';
import {
  authPanel,
  expect,
  fictionalRegisteredDevice,
  fictionalStaff,
  signIn,
  test,
} from './helpers/auth-mock.js';

function panel(page: Page) {
  return page.getByRole('region', { name: 'Device lookup', exact: true });
}

async function search(page: Page, serial = ' demo-123 ') {
  await panel(page).getByLabel('Serial number', { exact: true }).fill(serial);
  await panel(page)
    .getByRole('button', { name: 'Find device', exact: true })
    .click();
}

test('hides lookup while signed out without making a lookup request', async ({
  page,
  services,
}) => {
  await page.goto('/');
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  expect(services.lookupCalls).toEqual([]);
});

for (const role of ['WAREHOUSE_STAFF', 'SUPPORT_STAFF']) {
  test(`hides lookup for ${role}`, async ({ page, services }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role } });
    await signIn(page, '/devices');
    await expect(authPanel(page)).toContainText(`Role: ${role}`);
    await expect(panel(page)).toHaveCount(0);
    expect(services.lookupCalls).toEqual([]);
  });
}

for (const status of [401, 403, 500]) {
  test(`hides lookup when staff access returns ${status}`, async ({
    page,
    services,
  }) => {
    services.staff = (route) => route.fulfill({ status });
    await signIn(page, '/devices');
    await expect(authPanel(page).getByRole('alert')).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
    expect(services.lookupCalls).toEqual([]);
  });
}

for (const role of ['STORE_STAFF', 'ADMIN']) {
  test(`lets ${role} search on submission using the session token`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role } });
    await signIn(page, '/devices');
    await expect(
      panel(page).getByRole('form', { name: 'Find device' }),
    ).toBeVisible();
    expect(services.lookupCalls).toEqual([]);
    await search(page);
    await expect(panel(page).getByRole('status')).toHaveText(
      'Device DEMO-123 found.',
    );
    await expect(panel(page).getByRole('term')).toHaveText([
      'Serial number',
      'Brand',
      'Model',
      'Purchase date',
      'Warranty months',
    ]);
    await expect(panel(page).getByRole('definition')).toHaveText([
      'DEMO-123',
      'Fictional Devices',
      'Demo Phone',
      '2026-12-02',
      '12',
    ]);
    expect(services.lookupCalls).toHaveLength(1);
    expect(services.lookupCalls[0].authorization).toBe(
      `Bearer ${services.session.access_token}`,
    );
    expect(
      new URL(services.lookupCalls[0].url).searchParams.get('serialNumber'),
    ).toBe(' demo-123 ');
    await expect(panel(page).getByLabel('Serial number')).toHaveValue(
      ' demo-123 ',
    );
    await expect(
      panel(page).getByRole('button', { name: 'Find device', exact: true }),
    ).toBeEnabled();
  });
}

test('required input prevents an empty submission', async ({
  page,
  services,
}) => {
  await signIn(page, '/devices');
  await panel(page)
    .getByRole('button', { name: 'Find device', exact: true })
    .click();
  expect(services.lookupCalls).toEqual([]);
  await expect(panel(page).getByLabel('Serial number')).toHaveAttribute(
    'maxlength',
    '100',
  );
});

test('disables controls and ignores a duplicate submit while searching', async ({
  page,
  services,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  services.lookupDevice = async (route) => {
    await gate;
    await route.fulfill({ json: fictionalRegisteredDevice });
  };
  try {
    await signIn(page, '/devices');
    await search(page);
    await expect(
      panel(page).getByRole('form', { name: 'Find device' }),
    ).toHaveAttribute('aria-busy', 'true');
    await expect(panel(page).getByLabel('Serial number')).toBeDisabled();
    await expect(
      panel(page).getByRole('button', { name: 'Searching…' }),
    ).toBeDisabled();
    await panel(page)
      .getByRole('form', { name: 'Find device' })
      .dispatchEvent('submit');
    expect(services.lookupCalls).toHaveLength(1);
  } finally {
    release();
  }
  await expect(panel(page).getByRole('status')).toHaveText(
    'Device DEMO-123 found.',
  );
  await expect(
    panel(page).getByRole('form', { name: 'Find device' }),
  ).toHaveAttribute('aria-busy', 'false');
  await expect(panel(page).getByLabel('Serial number')).toBeEnabled();
});

for (const [status, message] of [
  [400, 'Enter a valid serial number.'],
  [
    401,
    'Your session could not be verified. Please sign out and sign in again.',
  ],
  [403, 'You do not have permission to look up devices.'],
  [404, 'No device was found in your permitted stores.'],
  [500, 'Unable to look up the device. Please try again.'],
  [503, 'Unable to look up the device. Please try again.'],
] as const) {
  test(`shows the correct message for ${status} and permits a manual retry`, async ({
    page,
    services,
  }) => {
    services.lookupDevice = (route) => route.fulfill({ status });
    await signIn(page, '/devices');
    await search(page);
    await expect(panel(page).getByRole('alert')).toHaveText(message);
    await expect(panel(page).getByRole('status')).toHaveCount(0);
    await expect(panel(page).getByLabel('Serial number')).toHaveValue(
      ' demo-123 ',
    );
    await expect(
      panel(page).getByRole('button', { name: 'Find device', exact: true }),
    ).toBeEnabled();
    expect(services.lookupCalls).toHaveLength(1);
    services.lookupDevice = (route) =>
      route.fulfill({ json: fictionalRegisteredDevice });
    await search(page);
    await expect(panel(page).getByRole('status')).toHaveText(
      'Device DEMO-123 found.',
    );
    await expect(panel(page).getByRole('alert')).toHaveCount(0);
    expect(services.lookupCalls).toHaveLength(2);
  });
}

for (const failure of ['network', 'invalid JSON', 'invalid device']) {
  test(`shows a generic error for ${failure} and re-enables controls`, async ({
    page,
    services,
  }) => {
    services.lookupDevice = (route) => {
      if (failure === 'network') return route.abort('failed');
      if (failure === 'invalid JSON')
        return route.fulfill({
          status: 200,
          body: '{',
          contentType: 'application/json',
        });
      return route.fulfill({
        json: { ...fictionalRegisteredDevice, purchase: null },
      });
    };
    await signIn(page, '/devices');
    await search(page);
    await expect(panel(page).getByRole('alert')).toHaveText(
      'Unable to look up the device. Please try again.',
    );
    await expect(
      panel(page).getByRole('button', { name: 'Find device', exact: true }),
    ).toBeEnabled();
    await expect(panel(page).getByRole('status')).toHaveCount(0);
    expect(services.lookupCalls).toHaveLength(1);
  });
}

test('clears a previous found device when the next lookup fails', async ({
  page,
  services,
}) => {
  await signIn(page, '/devices');
  await search(page);
  await expect(panel(page).getByRole('status')).toHaveText(
    'Device DEMO-123 found.',
  );
  services.lookupDevice = (route) => route.fulfill({ status: 404 });
  await search(page, 'MISSING-123');
  await expect(panel(page).getByRole('alert')).toHaveText(
    'No device was found in your permitted stores.',
  );
  await expect(panel(page).getByRole('status')).toHaveCount(0);
  await expect(panel(page).getByRole('definition')).toHaveCount(0);
});

test.describe('Purchase date display', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });
  test('preserves the purchase calendar date in a timezone behind UTC', async ({
    page,
    services,
  }) => {
    services.lookupDevice = (route) =>
      route.fulfill({
        json: {
          ...fictionalRegisteredDevice,
          purchase: {
            ...fictionalRegisteredDevice.purchase,
            purchasedOn: '2024-02-29',
          },
        },
      });
    await signIn(page, '/devices');
    await search(page);
    await expect(panel(page).getByRole('definition')).toContainText([
      'DEMO-123',
      'Fictional Devices',
      'Demo Phone',
      '2024-02-29',
      '12',
    ]);
  });
});

test('sign-out removes a pending lookup and a late result cannot restore it', async ({
  page,
  services,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  services.lookupDevice = async (route) => {
    await gate;
    await route.fulfill({ json: fictionalRegisteredDevice });
  };
  let response: ReturnType<Page['waitForResponse']> | undefined;
  try {
    await signIn(page, '/devices');
    await search(page);
    await expect.poll(() => services.lookupCalls.length).toBe(1);
    response = page.waitForResponse(
      (result) => new URL(result.url()).pathname === '/api/devices/lookup',
    );
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
  } finally {
    release();
  }
  await response;
  await expect(panel(page)).toHaveCount(0);
  await signIn(page, '/devices');
  await expect(panel(page).getByLabel('Serial number')).toHaveValue('');
  await expect(panel(page).getByRole('status')).toHaveCount(0);
});
