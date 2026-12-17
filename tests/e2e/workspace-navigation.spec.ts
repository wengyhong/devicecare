import {
  test,
  expect,
  signIn,
  fictionalStaff,
  fictionalClaimDetails,
  fictionalClaimList,
  fictionalEmail,
  fictionalPassword,
} from './helpers/auth-mock';

const navigation = (page: import('@playwright/test').Page) =>
  page.getByRole('navigation', { name: 'Main navigation' });

for (const [role, links] of [
  ['STORE_STAFF', ['Overview', 'Claims', 'Devices']],
  ['WAREHOUSE_STAFF', ['Overview', 'Claims']],
  ['SUPPORT_STAFF', ['Overview', 'Claims']],
  ['ADMIN', ['Overview', 'Claims', 'Devices', 'Automation']],
] as const) {
  test(`${role} sees its permitted navigation and only the current screen loads`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role } });
    await signIn(page);
    await expect(
      page.getByRole('heading', { name: 'Overview', exact: true }),
    ).toBeVisible();
    await expect(navigation(page).getByRole('link')).toHaveText([...links]);
    await expect(
      navigation(page).getByRole('link', { name: 'Overview' }),
    ).toHaveAttribute('aria-current', 'page');
    await expect(
      page.getByRole('region', { name: 'Operational dashboard' }),
    ).toBeVisible();
    if (role === 'STORE_STAFF') {
      await expect(
        page.getByRole('region', { name: 'Recent claims' }).getByRole('table'),
      ).toBeVisible();
      expect(services.claimListCalls.length).toBeGreaterThan(0);
      expect(
        services.claimListCalls.every(
          (call) => new URL(call.url).searchParams.get('pageSize') === '5',
        ),
      ).toBe(true);
    } else {
      expect(services.claimListCalls).toHaveLength(0);
    }
    expect(services.lookupCalls).toHaveLength(0);
    expect(services.outboxEventListCalls).toHaveLength(0);
  });
}

for (const role of ['WAREHOUSE_STAFF', 'SUPPORT_STAFF'] as const) {
  test(`${role} cannot mount Devices through a direct URL`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role } });
    await signIn(page, '/devices');
    await expect(page.getByRole('alert')).toHaveText(
      'Your staff role does not have access to this screen.',
    );
    await expect(
      page.getByRole('region', { name: 'Device lookup' }),
    ).toHaveCount(0);
    expect(services.lookupCalls).toHaveLength(0);
  });
}

test('a signed-out deep link returns to that claim after sign-in and survives reload', async ({
  page,
  services,
}) => {
  await signIn(page, `/claims/${fictionalClaimDetails.id}`);
  const details = page.getByRole('region', {
    name: 'Claim details',
    exact: true,
  });
  await expect(details).toContainText(fictionalClaimDetails.description);
  await expect(page).toHaveURL(`/claims/${fictionalClaimDetails.id}`);
  expect(services.claimListCalls).toHaveLength(0);
  expect(services.dashboardCalls).toHaveLength(0);
  await page.reload();
  await expect(details).toContainText(fictionalClaimDetails.description);
  await details
    .getByRole('button', { name: 'Back from claim details' })
    .click();
  await expect(page).toHaveURL('/claims');
  await expect(
    page.getByRole('region', { name: 'Claims', exact: true }),
  ).toBeVisible();
});

test('claim filters, pagination, detail origin, and browser Back/Forward remain in the URL', async ({
  page,
  services,
}) => {
  services.getClaims = (route) =>
    route.fulfill({
      json: {
        ...fictionalClaimList,
        total: 41,
        page: Number(new URL(route.request().url()).searchParams.get('page')),
      },
    });
  await signIn(page, '/claims');
  const list = page.getByRole('region', { name: 'Claims', exact: true });
  await list.getByLabel('Claim status').selectOption('SUBMITTED');
  await expect(list.getByRole('table')).toBeVisible();
  await list.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page).toHaveURL('/claims?status=SUBMITTED&page=2');
  await list
    .getByRole('button', { name: fictionalClaimDetails.id, exact: true })
    .click();
  await expect(page).toHaveURL(`/claims/${fictionalClaimDetails.id}`);
  await page.goBack();
  await expect(page).toHaveURL('/claims?status=SUBMITTED&page=2');
  await expect(list.getByLabel('Claim status')).toHaveValue('SUBMITTED');
  await page.goForward();
  await page
    .getByRole('button', { name: 'Back from claim details', exact: true })
    .click();
  await expect(page).toHaveURL('/claims?status=SUBMITTED&page=2');
  await page.reload();
  await expect(list.getByRole('status')).toContainText('Page 2');
  await expect(list.getByLabel('Claim status')).toHaveValue('SUBMITTED');
});

for (const query of [
  'page=0',
  'page=10001',
  'page=bad',
  'page=1&page=2',
  'status=UNKNOWN',
  'status=SUBMITTED&status=RESOLVED',
]) {
  test(`invalid URL filters (${query}) do not request claims and can be reset`, async ({
    page,
    services,
  }) => {
    await signIn(page, `/claims?${query}`);
    await expect(page.getByRole('alert')).toHaveText(
      'The claim filters are invalid.',
    );
    expect(services.claimListCalls).toHaveLength(0);
    await page.getByRole('link', { name: 'Reset filters' }).click();
    await expect(
      page
        .getByRole('region', { name: 'Claims', exact: true })
        .getByRole('table'),
    ).toBeVisible();
  });
}

test('admin automation tabs load one section at a time and keep a shared claim destination', async ({
  page,
  services,
}) => {
  services.staff = (route) =>
    route.fulfill({ json: { ...fictionalStaff, role: 'ADMIN' } });
  await signIn(page, '/automation');
  await expect(page).toHaveURL('/automation/events');
  await expect(
    page.getByRole('region', { name: 'Automation events', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('link', { name: 'Notification previews', exact: true })
    .click();
  await expect(page).toHaveURL('/automation/previews');
  await expect(
    page.getByRole('region', { name: 'Notification preview inbox' }),
  ).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Automation events', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Notification previews', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
  await page.goBack();
  await expect(
    page.getByRole('region', { name: 'Automation events', exact: true }),
  ).toBeVisible();
});

test('unknown URLs have a useful recovery link', async ({ page }) => {
  await signIn(page, '/missing-screen');
  await expect(
    page.getByRole('heading', { name: 'Page not found', level: 2 }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Return to Overview' }).click();
  await expect(page).toHaveURL('/');
});

test('signing out removes protected content and restores the current route only after sign-in', async ({
  page,
}) => {
  await signIn(page, `/claims/${fictionalClaimDetails.id}`);
  await expect(
    page.getByRole('region', { name: 'Claim details', exact: true }),
  ).toContainText(fictionalClaimDetails.description);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL('/sign-in');
  await expect(
    page.getByRole('region', { name: 'Claim details', exact: true }),
  ).toHaveCount(0);
  await expect(navigation(page)).toHaveCount(0);
  await page.getByLabel('Email', { exact: true }).fill(fictionalEmail);
  await page.getByLabel('Password', { exact: true }).fill(fictionalPassword);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(`/claims/${fictionalClaimDetails.id}`);
  await expect(
    page.getByRole('region', { name: 'Claim details', exact: true }),
  ).toContainText(fictionalClaimDetails.description);
});

for (const width of [375, 1280]) {
  test(`footer stays at the viewport bottom across pages and long claim scrolling at ${width}px`, async ({
    page,
    services,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role: 'ADMIN' } });
    await signIn(page);
    const footer = page.getByRole('contentinfo');
    const main = page.getByRole('main');
    async function navigate(name: string) {
      if (width === 375)
        await page
          .getByRole('button', { name: 'Open navigation', exact: true })
          .click();
      await navigation(page).getByRole('link', { name, exact: true }).click();
      await expect(
        main.getByRole('heading', { level: 1, name, exact: true }),
      ).toBeVisible();
    }
    for (const name of ['Overview', 'Claims', 'Devices', 'Automation']) {
      await navigate(name);
      const bounds = (await footer.boundingBox())!;
      expect(bounds.y + bounds.height).toBe(900);
      await expect(
        footer.getByText('Account details', { exact: true }),
      ).toBeVisible();
    }
    await navigate('Claims');
    await page
      .getByRole('region', { name: 'Claims', exact: true })
      .getByRole('button', { name: fictionalClaimDetails.id, exact: true })
      .click();
    await expect(
      page.getByRole('region', { name: 'Claim history', exact: true }),
    ).toBeVisible();
    const before = (await footer.boundingBox())!;
    await main.evaluate((element) => element.scrollTo({ top: 0 }));
    await main.evaluate((element) =>
      element.scrollTo({ top: element.scrollHeight }),
    );
    await expect
      .poll(() => main.evaluate((element) => element.scrollTop))
      .toBeGreaterThan(0);
    const after = (await footer.boundingBox())!;
    expect(after.y).toBe(before.y);
    expect(after.y + after.height).toBe(900);
    expect(
      await main.evaluate(
        (element) =>
          element.scrollHeight - element.scrollTop - element.clientHeight,
      ),
    ).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await page.screenshot({
      path: testInfo.outputPath(`fixed-footer-${width}.png`),
    });
    await footer.getByText('Account details', { exact: true }).click();
    await footer.getByText('Connected & ready', { exact: true }).click();
    await footer
      .getByRole('button', { name: 'Check connection', exact: true })
      .focus();
    await expect(
      footer.getByRole('button', { name: 'Check connection', exact: true }),
    ).toBeFocused();
    const expanded = (await footer.boundingBox())!;
    expect(expanded.y + expanded.height).toBe(900);
    expect(expanded.height).toBeLessThanOrEqual(315);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });

  test(`navigation and claims fit a ${width}px screen with keyboard access`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await signIn(page);
    await expect(
      page.getByRole('heading', { name: 'Overview', exact: true }),
    ).toBeVisible();
    if (width === 375) {
      const trigger = page.getByRole('button', {
        name: /^(Open|Close) navigation$/,
      });
      await trigger.click();
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      await navigation(page).getByRole('link', { name: 'Claims' }).focus();
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
      await trigger.click();
    }
    await navigation(page)
      .getByRole('link', { name: 'Claims', exact: true })
      .focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/claims');
    await expect(
      page
        .getByRole('region', { name: 'Claims', exact: true })
        .getByRole('table'),
    ).toBeVisible();
    await expect(page.getByRole('main')).toBeFocused();
    const row = page
      .getByRole('region', { name: 'Claims', exact: true })
      .getByRole('row')
      .nth(1);
    const rowBounds = await row.boundingBox();
    expect(rowBounds).not.toBeNull();
    // UUIDs should remain readable rather than stacking into a phone-height row.
    expect(rowBounds!.height).toBeLessThan(150);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    if (width === 375)
      await expect(
        page.getByRole('button', { name: 'Open navigation' }),
      ).toHaveAttribute('aria-expanded', 'false');
    await page.screenshot({
      path: testInfo.outputPath(`claims-${width}.png`),
      fullPage: true,
    });
  });
}
