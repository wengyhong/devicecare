import {
  test,
  expect,
  signIn,
  fictionalStaff,
  fictionalClaimDetails,
} from './helpers/auth-mock.js';

const completion = {
  completionDetails:
    '<img src=x onerror=alert(1)>\nFictional repair completed and tested.',
  completedAt: '2026-12-04T04:00:00.123Z',
  completedBy: {
    id: fictionalStaff.staffId,
    displayName: '<script>alert(1)</script> Fictional Completer',
  },
};

for (const role of [
  'STORE_STAFF',
  'SUPPORT_STAFF',
  'WAREHOUSE_STAFF',
  'ADMIN',
]) {
  test(`shows saved completion notes read-only for an authorised ${role}`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role } });
    services.getClaimDetails = (route) =>
      route.fulfill({
        json: { ...fictionalClaimDetails, status: 'RESOLVED', completion },
      });
    await signIn(page);
    await page
      .getByRole('region', { name: 'Claims', exact: true })
      .getByRole('button', { name: fictionalClaimDetails.id, exact: true })
      .click();
    const section = page.getByRole('region', {
      name: 'Action completion',
      exact: true,
    });
    await expect(section.getByRole('definition').first()).toHaveText(
      completion.completionDetails,
    );
    await expect(section.getByRole('definition').first()).toHaveCSS(
      'white-space',
      'pre-wrap',
    );
    await expect(
      section.getByText(completion.completedBy.displayName, { exact: true }),
    ).toBeVisible();
    await expect(section.locator('time')).toHaveAttribute(
      'datetime',
      completion.completedAt,
    );
    await expect(
      section.locator('img, script, textarea, button, input'),
    ).toHaveCount(0);
    await page.reload();
    await page
      .getByRole('region', { name: 'Claims', exact: true })
      .getByRole('button', { name: fictionalClaimDetails.id, exact: true })
      .click();
    await expect(section.getByRole('definition').first()).toHaveText(
      completion.completionDetails,
    );
  });
}

for (const status of ['ACTION_IN_PROGRESS', 'RESOLVED']) {
  test(`does not invent completion notes when no action completion exists for ${status}`, async ({
    page,
    services,
  }) => {
    services.getClaimDetails = (route) =>
      route.fulfill({ json: { ...fictionalClaimDetails, status } });
    await signIn(page);
    await page
      .getByRole('region', { name: 'Claims', exact: true })
      .getByRole('button', { name: fictionalClaimDetails.id, exact: true })
      .click();
    await expect(
      page
        .getByRole('region', { name: 'Claim details', exact: true })
        .locator(':scope > dl'),
    ).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Action completion', exact: true }),
    ).toHaveCount(0);
  });
}

for (const { timezoneId, expected } of [
  { timezoneId: 'UTC', expected: '04/12/2026, 04:00:00' },
  { timezoneId: 'Asia/Kuala_Lumpur', expected: '04/12/2026, 12:00:00' },
]) {
  test.describe(`Completion time in ${timezoneId}`, () => {
    test.use({ timezoneId, locale: 'en-GB' });
    test('shows local time and retains the UTC instant', async ({
      page,
      services,
    }) => {
      services.getClaimDetails = (route) =>
        route.fulfill({
          json: { ...fictionalClaimDetails, status: 'RESOLVED', completion },
        });
      await signIn(page);
      await page
        .getByRole('region', { name: 'Claims', exact: true })
        .getByRole('button', { name: fictionalClaimDetails.id, exact: true })
        .click();
      const time = page
        .getByRole('region', { name: 'Action completion', exact: true })
        .locator('time');
      await expect(time).toHaveText(expected);
      await expect(time).toHaveAttribute('datetime', completion.completedAt);
    });
  });
}

for (const [name, value] of [
  ['blank notes', { ...completion, completionDetails: '  ' }],
  ['missing notes', { ...completion, completionDetails: undefined }],
  ['overlong notes', { ...completion, completionDetails: 'x'.repeat(4001) }],
  ['invalid time', { ...completion, completedAt: 'invalid' }],
  ['missing actor', { ...completion, completedBy: null }],
]) {
  test(`rejects malformed completion data: ${name}`, async ({
    page,
    services,
  }) => {
    services.getClaimDetails = (route) =>
      route.fulfill({ json: { ...fictionalClaimDetails, completion: value } });
    await signIn(page);
    await page
      .getByRole('region', { name: 'Claims', exact: true })
      .getByRole('button', { name: fictionalClaimDetails.id, exact: true })
      .click();
    await expect(
      page
        .getByRole('region', { name: 'Claim details', exact: true })
        .getByRole('alert'),
    ).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Action completion', exact: true }),
    ).toHaveCount(0);
  });
}
