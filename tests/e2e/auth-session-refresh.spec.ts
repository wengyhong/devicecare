import {
  test,
  expect,
  authPanel,
  createFictionalSession,
  fictionalStaff,
  signIn,
} from './helpers/auth-mock';

const refreshUrl =
  'https://devicecaretest.supabase.co/auth/v1/token?grant_type=refresh_token';
const storageKey = 'sb-devicecaretest-auth-token';

test('automatically refreshes an open workspace and reloads permissions using the new token', async ({
  page,
  services,
}) => {
  const refreshed = createFictionalSession(7200);
  const refreshBodies: unknown[] = [];
  await page.route(refreshUrl, async (route) => {
    refreshBodies.push(route.request().postDataJSON());
    await route.fulfill({ json: refreshed });
  });

  await page.clock.install();
  await signIn(page);
  await expect(authPanel(page)).toContainText('Role: STORE_STAFF');
  services.staff = (route) =>
    route.fulfill({
      json: { ...fictionalStaff, role: 'SUPPORT_STAFF', storeIds: [] },
    });

  await page.clock.fastForward('01:00:00');

  await expect(authPanel(page)).toContainText('Role: SUPPORT_STAFF');
  await expect(authPanel(page)).toContainText('Assigned stores: 0');
  expect(refreshBodies).toEqual([
    { refresh_token: services.session.refresh_token },
  ]);
  expect(services.staffTokens.at(-1)).toBe(`Bearer ${refreshed.access_token}`);
  expect(services.signInCalls).toHaveLength(1);
});

test('refreshes an expired stored session before restoring staff access', async ({
  page,
  services,
}) => {
  const expired = createFictionalSession(-60);
  const refreshed = createFictionalSession(7200);
  const refreshBodies: unknown[] = [];
  await page.route(refreshUrl, async (route) => {
    refreshBodies.push(route.request().postDataJSON());
    await route.fulfill({ json: refreshed });
  });
  await page.goto('/sign-in');
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await page.evaluate(
    ({ key, session }) => localStorage.setItem(key, JSON.stringify(session)),
    { key: storageKey, session: expired },
  );
  await page.reload();

  await expect(authPanel(page)).toContainText('Role: STORE_STAFF');
  expect(refreshBodies).toEqual([{ refresh_token: expired.refresh_token }]);
  expect(services.signInCalls).toHaveLength(0);
  expect(services.staffTokens.length).toBeGreaterThan(0);
  expect(
    services.staffTokens.every(
      (token) => token === `Bearer ${refreshed.access_token}`,
    ),
  ).toBe(true);
});

for (const failure of ['network', '503'] as const) {
  test(`recovers from a temporary refresh ${failure} failure without signing out`, async ({
    page,
    services,
  }) => {
    const refreshed = createFictionalSession(7200);
    const refreshBodies: unknown[] = [];
    let release!: () => void;
    const recovery = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(refreshUrl, async (route) => {
      refreshBodies.push(route.request().postDataJSON());
      if (refreshBodies.length === 1) {
        if (failure === 'network') await route.abort();
        else
          await route.fulfill({
            status: 503,
            json: { message: 'Private temporary Auth failure' },
          });
        return;
      }
      await recovery;
      await route.fulfill({ json: refreshed });
    });

    await page.clock.install();
    await signIn(page);
    await expect(authPanel(page)).toContainText('Role: STORE_STAFF');
    services.staff = (route) =>
      route.fulfill({
        json: { ...fictionalStaff, role: 'SUPPORT_STAFF' },
      });

    try {
      await page.clock.fastForward('01:00:00');
      await expect.poll(() => refreshBodies.length).toBe(2);
      await expect(authPanel(page)).toContainText('Role: STORE_STAFF');
      await expect(page.getByLabel('Email', { exact: true })).toHaveCount(0);
      expect(
        await page.evaluate(
          (key) => localStorage.getItem(key) !== null,
          storageKey,
        ),
      ).toBe(true);
      expect(services.signOutScopes).toHaveLength(0);
    } finally {
      release();
    }

    await expect(authPanel(page)).toContainText('Role: SUPPORT_STAFF');
    expect(services.staffTokens.at(-1)).toBe(
      `Bearer ${refreshed.access_token}`,
    );
    expect(refreshBodies).toEqual([
      { refresh_token: services.session.refresh_token },
      { refresh_token: services.session.refresh_token },
    ]);
    expect(services.signInCalls).toHaveLength(1);
    expect(services.signOutScopes).toHaveLength(0);
    await expect(page.locator('body')).not.toContainText(
      'Private temporary Auth failure',
    );
  });
}

test('a rejected automatic refresh removes the open workspace and permits a fresh sign-in', async ({
  page,
  services,
}) => {
  const refreshBodies: unknown[] = [];
  await page.route(refreshUrl, async (route) => {
    refreshBodies.push(route.request().postDataJSON());
    await route.fulfill({
      status: 400,
      json: {
        code: 'refresh_token_not_found',
        message: 'Private refresh failure details',
      },
    });
  });
  await page.clock.install();
  await signIn(page);
  await expect(authPanel(page)).toContainText('Role: STORE_STAFF');
  await page.clock.fastForward('01:00:00');

  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(authPanel(page)).not.toContainText('Staff ID:');
  await expect(page.locator('body')).not.toContainText(
    'Private refresh failure details',
  );
  expect(refreshBodies).toEqual([
    { refresh_token: services.session.refresh_token },
  ]);
  expect(
    await page.evaluate((key) => localStorage.getItem(key), storageKey),
  ).toBeNull();

  await page.clock.resume();
  await signIn(page);
  await expect(authPanel(page)).toContainText('Role: STORE_STAFF');
  expect(services.signInCalls).toHaveLength(2);
});
