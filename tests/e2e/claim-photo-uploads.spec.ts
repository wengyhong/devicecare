import type { Page } from '@playwright/test';
import {
  test,
  expect,
  signIn,
  fictionalClaimDetails,
  fictionalStaff,
} from './helpers/auth-mock.js';

const photo = {
  id: '88888888-8888-4888-8888-888888888888',
  mimeType: 'image/png',
  sizeBytes: 128,
  createdAt: '2026-12-08T04:00:00Z',
};
const nextPhoto = { ...photo, id: '99999999-9999-4999-8999-999999999999' };
const imageUrl =
  'https://devicecaretest.supabase.co/storage/v1/object/sign/fictional/upload.png?token=fictional';
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf1sAAAAASUVORK5CYII=',
  'base64',
);
function details(page: Page) {
  return page.getByRole('region', { name: 'Claim details', exact: true });
}
function form(page: Page) {
  return details(page)
    .getByRole('region', { name: 'Claim photos', exact: true })
    .getByRole('form', {
      name: 'Upload claim photos',
      exact: true,
    });
}
function photos(page: Page) {
  return details(page).getByRole('region', {
    name: 'Claim photos',
    exact: true,
  });
}
async function open(page: Page) {
  await signIn(page, '/claims');
  await page
    .getByRole('region', { name: 'Claims', exact: true })
    .getByRole('button', { name: fictionalClaimDetails.id, exact: true })
    .click();
  await expect(photos(page)).toBeVisible();
}
async function submit(page: Page, name = 'fictional.png') {
  await form(page)
    .getByLabel('Photos', { exact: true })
    .setInputFiles({ name, mimeType: 'image/png', buffer: png });
  await form(page)
    .getByRole('button', { name: 'Upload photos', exact: true })
    .click();
}

for (const width of [375, 1280]) {
  test(`compact batch uploader fits ${width}px and refreshes the gallery after two photos`, async ({
    page,
    services,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const saved: (typeof photo)[] = [];
    services.getClaimAttachments = (route) => route.fulfill({ json: saved });
    services.uploadClaimPhoto = (route) => {
      const added = saved.length === 0 ? photo : nextPhoto;
      saved.unshift(added);
      return route.fulfill({
        status: 201,
        json: { ...added, claimId: fictionalClaimDetails.id },
      });
    };
    services.getPhotoAccessUrl = (route) =>
      route.fulfill({ json: { url: imageUrl, expiresInSeconds: 60 } });
    await page.route(imageUrl, (route) =>
      route.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        contentType: 'image/png',
        body: png,
      }),
    );
    await open(page);
    const assessment = details(page).getByRole('region', {
      name: 'Assessment',
      exact: true,
    });
    await expect(assessment.getByRole('form')).toHaveCount(0);
    const uploader = await form(page).boundingBox();
    expect(uploader!.width).toBeLessThanOrEqual(384);
    const photoBounds = (await photos(page).boundingBox())!;
    expect(uploader!.x + uploader!.width / 2).toBeCloseTo(
      photoBounds.x + photoBounds.width / 2,
      0,
    );
    await form(page)
      .getByLabel('Photos', { exact: true })
      .setInputFiles(
        ['one.png', 'two.png'].map((name) => ({
          name,
          mimeType: 'image/png',
          buffer: png,
        })),
      );
    await photos(page).screenshot({
      path: testInfo.outputPath(`photos-upload-${width}.png`),
    });
    await form(page)
      .getByRole('button', { name: 'Upload photos', exact: true })
      .click();
    await expect(form(page).getByLabel('Photos', { exact: true })).toHaveValue(
      '',
    );
    await expect(form(page).getByRole('status')).toHaveCount(0);
    await expect(
      photos(page)
        .getByRole('list', { name: 'Attached photos', exact: true })
        .getByRole('listitem'),
    ).toHaveCount(2);
    expect(services.photoUploadCalls).toHaveLength(2);
    const assessmentBounds = (await assessment.boundingBox())!;
    const galleryBounds = (await photos(page).boundingBox())!;
    const decisionBounds = (await details(page)
      .getByRole('region', { name: 'Decision', exact: true })
      .boundingBox())!;
    expect(galleryBounds.y).toBeGreaterThanOrEqual(
      assessmentBounds.y + assessmentBounds.height,
    );
    expect(decisionBounds.y).toBeGreaterThanOrEqual(
      galleryBounds.y + galleryBounds.height,
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}

for (const status of [
  'SUBMITTED',
  'ASSESSMENT',
  'DECISION_PENDING',
  'ACTION_IN_PROGRESS',
  'RESOLVED',
]) {
  for (const role of [
    'STORE_STAFF',
    'ADMIN',
    'WAREHOUSE_STAFF',
    'SUPPORT_STAFF',
  ]) {
    test(`${role} ${status}: ${role !== 'SUPPORT_STAFF' && status !== 'RESOLVED' ? 'shows' : 'hides'} uploading while keeping photos visible`, async ({
      page,
      services,
    }) => {
      services.staff = (route) =>
        route.fulfill({ json: { ...fictionalStaff, role } });
      services.getClaimDetails = (route) =>
        route.fulfill({
          json: {
            ...fictionalClaimDetails,
            status,
            resolvedAt: status === 'RESOLVED' ? '2026-12-08T04:00:00Z' : null,
            assignedAssessor:
              role === 'WAREHOUSE_STAFF'
                ? {
                    id: fictionalStaff.staffId,
                    displayName: 'Fictional Warehouse Staff',
                  }
                : null,
          },
        });
      await open(page);
      if (role !== 'SUPPORT_STAFF' && status !== 'RESOLVED')
        await expect(form(page)).toBeVisible();
      else await expect(form(page)).toHaveCount(0);
      await expect(photos(page).getByRole('status')).toHaveText(
        'No photos attached.',
      );
      expect(services.photoUploadCalls).toEqual([]);
    });
  }
}

for (const assignedAssessor of [
  null,
  {
    id: '44444444-4444-4444-8444-444444444444',
    displayName: 'Another Fictional Assessor',
  },
]) {
  test(`hides uploading for warehouse staff with ${assignedAssessor ? 'another assessor' : 'no assessor'}`, async ({
    page,
    services,
  }) => {
    services.staff = (route) =>
      route.fulfill({ json: { ...fictionalStaff, role: 'WAREHOUSE_STAFF' } });
    services.getClaimDetails = (route) =>
      route.fulfill({ json: { ...fictionalClaimDetails, assignedAssessor } });
    await open(page);
    await expect(form(page)).toHaveCount(0);
    await expect(photos(page)).toBeVisible();
  });
}

test('confirmed uploads refresh only photos, reset the picker, and allow another selection', async ({
  page,
  services,
}) => {
  const saved: (typeof photo)[] = [];
  services.getClaimAttachments = (route) => route.fulfill({ json: saved });
  services.uploadClaimPhoto = (route) => {
    const added = saved.length === 0 ? photo : nextPhoto;
    saved.unshift(added);
    return route.fulfill({
      status: 201,
      json: { ...added, claimId: fictionalClaimDetails.id },
    });
  };
  services.getPhotoAccessUrl = (route) =>
    route.fulfill({ json: { url: imageUrl, expiresInSeconds: 60 } });
  await page.route(imageUrl, (route) =>
    route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      contentType: 'image/png',
      body: png,
    }),
  );
  await open(page);
  await expect(photos(page).getByRole('status')).toHaveText(
    'No photos attached.',
  );
  const detailsBefore = services.claimDetailCalls.length;
  const historyBefore = services.claimHistoryCalls.length;
  const photosBefore = services.attachmentListCalls.length;
  await submit(page);
  await expect(form(page).getByLabel('Photos', { exact: true })).toHaveValue(
    '',
  );
  await expect(form(page).getByRole('status')).toHaveCount(0);
  await expect(
    photos(page)
      .getByRole('list', { name: 'Attached photos', exact: true })
      .getByRole('listitem'),
  ).toHaveCount(1);
  await expect(
    form(page).getByRole('button', { name: 'Upload photos', exact: true }),
  ).toHaveCount(0);
  expect(services.claimDetailCalls).toHaveLength(detailsBefore);
  expect(services.claimHistoryCalls).toHaveLength(historyBefore);
  expect(services.attachmentListCalls).toHaveLength(photosBefore + 1);
  expect(services.photoUploadCalls).toEqual([
    {
      url: `http://127.0.0.1:3002/api/claims/${fictionalClaimDetails.id}/attachments`,
      method: 'POST',
      authorization: `Bearer ${services.session.access_token}`,
      contentType: expect.stringMatching(/^multipart\/form-data; boundary=/),
    },
  ]);

  await submit(page, 'another.png');
  await expect(
    photos(page)
      .getByRole('list', { name: 'Attached photos', exact: true })
      .getByRole('listitem'),
  ).toHaveCount(2);
  await expect(form(page).getByLabel('Photos', { exact: true })).toHaveValue(
    '',
  );
  await expect(form(page).getByRole('status')).toHaveCount(0);
  expect(services.photoUploadCalls).toHaveLength(2);
  await photos(page)
    .getByRole('button', { name: 'View photo 1', exact: true })
    .scrollIntoViewIfNeeded();
  await expect(photos(page).getByRole('img')).toHaveCount(2);
  const accessesBeforeOpen = services.photoAccessCalls.length;
  await photos(page)
    .getByRole('button', { name: 'View photo 1', exact: true })
    .click();
  await expect(page.getByRole('dialog').getByRole('img')).toBeVisible();
  expect(
    services.photoAccessCalls
      .slice(accessesBeforeOpen)
      .every((call) => call.url.includes(`/${nextPhoto.id}/access-url`)),
  ).toBe(true);
});

test('an unconfirmed upload does not refresh the list automatically or offer another upload', async ({
  page,
  services,
}) => {
  services.uploadClaimPhoto = (route) => route.fulfill({ status: 503 });
  await open(page);
  await expect(photos(page).getByRole('status')).toHaveText(
    'No photos attached.',
  );
  const before = services.attachmentListCalls.length;
  await submit(page);
  await expect(form(page).getByRole('alert')).toHaveText(
    'Unable to confirm photo upload. Refresh the photo list before trying again.',
  );
  expect(services.attachmentListCalls).toHaveLength(before);
  await expect(
    form(page).getByRole('button', {
      name: 'Upload more photos',
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(form(page).getByLabel('Photos', { exact: true })).toBeDisabled();
  await photos(page)
    .getByRole('button', { name: 'Refresh photos', exact: true })
    .click();
  await expect(photos(page).getByRole('status')).toHaveText(
    'No photos attached.',
  );
  await expect(form(page).getByLabel('Photos', { exact: true })).toBeDisabled();
});

test('closing details during an upload prevents a late success from refreshing closed claim photos', async ({
  page,
  services,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  services.uploadClaimPhoto = async (route) => {
    await gate;
    await route.fulfill({
      status: 201,
      json: { ...photo, claimId: fictionalClaimDetails.id },
    });
  };
  await open(page);
  await expect(photos(page).getByRole('status')).toHaveText(
    'No photos attached.',
  );
  const before = services.attachmentListCalls.length;
  await submit(page);
  await expect(form(page)).toHaveAttribute('aria-busy', 'true');
  const response = page.waitForResponse(
    (res) =>
      res.request().method() === 'POST' && res.url().endsWith('/attachments'),
  );
  await details(page)
    .getByRole('button', { name: 'Back from claim details', exact: true })
    .click();
  release();
  await (await response).finished();
  await page.evaluate(
    () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
  );
  await expect(details(page)).toHaveCount(0);
  expect(services.attachmentListCalls).toHaveLength(before);
});
