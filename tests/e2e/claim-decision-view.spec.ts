import {
  test,
  expect,
  signIn,
  fictionalStaff,
  fictionalClaimDetails,
} from './helpers/auth-mock.js';

const decision = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  outcome: 'REPAIR',
  rejectionReason: null as string | null,
  createdAt: '2026-12-04T04:00:00.000Z',
  decidedBy: { id: fictionalStaff.staffId, displayName: 'Fictional Admin' },
};

for (const role of [
  'STORE_STAFF',
  'SUPPORT_STAFF',
  'WAREHOUSE_STAFF',
  'ADMIN',
]) {
  for (const outcome of ['REPAIR', 'REPLACEMENT', 'REJECTION']) {
    test(`shows saved ${outcome} read-only for an authorised ${role}`, async ({
      page,
      services,
    }) => {
      services.staff = (route) =>
        route.fulfill({ json: { ...fictionalStaff, role } });
      const reason = '<img src=x onerror=alert(1)>\nFictional rejection.';
      const name = '<script>alert(1)</script> Fictional Admin';
      services.getClaimDetails = (route) =>
        route.fulfill({
          json: {
            ...fictionalClaimDetails,
            status: outcome === 'REJECTION' ? 'RESOLVED' : 'ACTION_IN_PROGRESS',
            decision: {
              ...decision,
              outcome,
              rejectionReason: outcome === 'REJECTION' ? reason : null,
              decidedBy: { ...decision.decidedBy, displayName: name },
            },
          },
        });
      await signIn(page, '/claims');
      await page
        .getByRole('region', { name: 'Claims', exact: true })
        .getByRole('button', { name: fictionalClaimDetails.id, exact: true })
        .click();
      const section = page.getByRole('region', {
        name: 'Decision',
        exact: true,
      });
      await expect(section.getByRole('definition').first()).toHaveText(
        outcome[0] + outcome.slice(1).toLowerCase(),
      );
      await expect(section.getByText(name, { exact: true })).toBeVisible();
      await expect(section.locator('time')).toHaveAttribute(
        'datetime',
        decision.createdAt,
      );
      if (outcome === 'REJECTION') {
        await expect(section.getByText(reason, { exact: true })).toBeVisible();
        await expect(section.getByText(reason, { exact: true })).toHaveCSS(
          'white-space',
          'pre-wrap',
        );
      } else
        await expect(
          section.getByText('Rejection reason', { exact: true }),
        ).toHaveCount(0);
      await expect(
        section.locator('img, script, input, textarea, button, select'),
      ).toHaveCount(0);
    });
  }
}

test('shows an empty state before a decision exists', async ({ page }) => {
  await signIn(page, '/claims');
  await page
    .getByRole('region', { name: 'Claims', exact: true })
    .getByRole('button', { name: fictionalClaimDetails.id, exact: true })
    .click();
  await expect(
    page.getByRole('region', { name: 'Decision', exact: true }),
  ).toHaveText('DecisionNo decision recorded yet.');
});

for (const [name, invalid] of [
  ['unknown outcome', { ...decision, outcome: 'UNKNOWN' }],
  [
    'repair reason',
    { ...decision, rejectionReason: 'Unexpected repair reason' },
  ],
  [
    'missing rejection reason',
    { ...decision, outcome: 'REJECTION', rejectionReason: null },
  ],
  [
    'blank rejection reason',
    { ...decision, outcome: 'REJECTION', rejectionReason: '   ' },
  ],
  [
    'overlong rejection reason',
    { ...decision, outcome: 'REJECTION', rejectionReason: 'x'.repeat(2001) },
  ],
  ['invalid timestamp', { ...decision, createdAt: 'invalid' }],
  [
    'invalid staff identity',
    { ...decision, decidedBy: { ...decision.decidedBy, id: 'invalid' } },
  ],
]) {
  test(`rejects malformed decision data: ${name}`, async ({ page }) => {
    await page.goto('/');
    const accepted = await page.evaluate(
      async (value) => {
        const path = '/src/claims/claim-details.ts';
        const { claimDetailsSchema } = await import(path);
        return claimDetailsSchema.safeParse(value).success;
      },
      { ...fictionalClaimDetails, decision: invalid },
    );
    expect(accepted).toBe(false);
  });
}

for (const { timezoneId, expected } of [
  { timezoneId: 'UTC', expected: '04/12/2026, 04:00:00' },
  { timezoneId: 'Asia/Kuala_Lumpur', expected: '04/12/2026, 12:00:00' },
]) {
  test.describe(`Decision time in ${timezoneId}`, () => {
    test.use({ timezoneId, locale: 'en-GB' });
    test('shows local time and preserves the UTC instant', async ({
      page,
      services,
    }) => {
      services.getClaimDetails = (route) =>
        route.fulfill({ json: { ...fictionalClaimDetails, decision } });
      await signIn(page, '/claims');
      await page
        .getByRole('region', { name: 'Claims', exact: true })
        .getByRole('button', { name: fictionalClaimDetails.id, exact: true })
        .click();
      const time = page
        .getByRole('region', { name: 'Decision', exact: true })
        .locator('time');
      await expect(time).toHaveText(expected);
      await expect(time).toHaveAttribute('datetime', decision.createdAt);
    });
  });
}
