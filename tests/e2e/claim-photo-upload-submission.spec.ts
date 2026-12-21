import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './helpers/auth-mock.js';

const uploadPath = '**/api/claims/*/attachments';
const attachment = {
  id: '22222222-2222-4222-8222-222222222222',
  claimId: '11111111-1111-4111-8111-111111111111',
  mimeType: 'image/png',
  sizeBytes: 9,
  createdAt: '2026-12-08T04:00:00Z',
};

const batch = ['first.png', 'second.png', 'third.png'].map((name) => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.from('fictional photo'),
}));

test('uploads a batch sequentially with per-photo progress and a single gallery notification', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const names: string[] = [];
  await page.route(uploadPath, async (route) => {
    const body = route.request().postData()!;
    names.push(
      batch.find((file) => body.includes(`filename="${file.name}"`))!.name,
    );
    if (names.length === 2) await gate;
    await route.fulfill({ status: 201, json: attachment });
  });
  await page.getByLabel('Photos', { exact: true }).setInputFiles(batch);
  await page
    .getByRole('button', { name: 'Upload photos', exact: true })
    .click();
  try {
    await expect(
      page
        .getByRole('form', { name: 'Upload claim photos', exact: true })
        .getByRole('status'),
    ).toHaveText('1 of 3 photos uploaded. Uploading…');
    await expect(
      page.getByRole('button', { name: 'Upload photos', exact: true }),
    ).toHaveCount(0);
    await forceSubmit(page);
    expect(names).toEqual(['first.png', 'second.png']);
    await expect(page.getByLabel('Upload confirmation count')).toHaveText('0');
  } finally {
    release();
  }
  await expect(page.getByLabel('Photos', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Upload confirmation count')).toHaveText('1');
  expect(names).toEqual(batch.map((file) => file.name));
  await forceSubmit(page);
  expect(names).toHaveLength(3);
});

for (const status of [400, 403, 503]) {
  test(`partial batch failure ${status} preserves successes and does not send or retry remaining files`, async ({
    page,
  }) => {
    let calls = 0;
    await page.route(uploadPath, (route) => {
      calls++;
      return calls === 1
        ? route.fulfill({ status: 201, json: attachment })
        : route.fulfill({ status });
    });
    await page.getByLabel('Photos', { exact: true }).setInputFiles(batch);
    await page
      .getByRole('button', { name: 'Upload photos', exact: true })
      .click();
    await expect(page.getByRole('alert')).toContainText('second.png:');
    await expect(
      page.getByText(/1 of 3 photos uploaded\. Upload stopped\./),
    ).toBeVisible();
    await expect(
      page.getByRole('list', { name: 'Selected photos' }),
    ).toHaveCount(0);
    await expect(page.getByLabel('Photos', { exact: true })).toBeDisabled();
    await expect(page.getByLabel('Upload confirmation count')).toHaveText('1');
    await expect(
      page.getByRole('button', { name: 'Upload more photos' }),
    ).toHaveCount(0);
    await forceSubmit(page);
    expect(calls).toBe(2);
  });
}

for (const invalid of [
  { name: 'empty.png', mimeType: 'image/png', buffer: Buffer.alloc(0) },
  { name: 'wrong.txt', mimeType: 'text/plain', buffer: Buffer.from('text') },
]) {
  test(`validates the whole selection before uploading: ${invalid.name}`, async ({
    page,
  }) => {
    let calls = 0;
    await page.route(uploadPath, (route) => {
      calls++;
      return route.fulfill({ status: 201, json: attachment });
    });
    await page
      .getByLabel('Photos', { exact: true })
      .setInputFiles([batch[0], invalid]);
    await expect(page.getByRole('alert')).toContainText(invalid.name);
    await expect(
      page.getByRole('button', { name: 'Upload photos', exact: true }),
    ).toHaveCount(0);
    await forceSubmit(page);
    expect(calls).toBe(0);
  });
}

test('leaving a batch in flight prevents the remaining queued photos from starting', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  await page.route(uploadPath, async (route) => {
    calls++;
    await gate;
    await route.fulfill({ status: 201, json: attachment });
  });
  await page.getByLabel('Photos', { exact: true }).setInputFiles(batch);
  await page
    .getByRole('button', { name: 'Upload photos', exact: true })
    .click();
  await expect.poll(() => calls).toBe(1);
  const response = page.waitForResponse(
    (res) =>
      res.request().method() === 'POST' && res.url().endsWith('/attachments'),
  );
  await page.getByRole('button', { name: 'Unmount form', exact: true }).click();
  release();
  await (await response).finished();
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(calls).toBe(1);
  await expect(page.getByLabel('Upload confirmation count')).toHaveText('0');
});

async function selectPhoto(page: Page) {
  await page.getByLabel('Photos', { exact: true }).setInputFiles({
    name: 'fictional.png',
    mimeType: 'image/png',
    buffer: Buffer.from('fictional'),
  });
}

async function forceSubmit(page: Page) {
  await page
    .getByRole('form', { name: 'Upload claim photos', exact: true })
    .evaluate((form) => {
      form.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
    });
}

test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/claim-photo-upload-form-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path.replace(/^\/+/, '')}`)};`,
    }),
  );
  await page.route(uploadPath, (route) =>
    route.fulfill({ status: 201, json: attachment }),
  );
  await page.goto('/');
});

test('sends the current claim and token, blocks concurrent submissions, and marks the form busy', async ({
  page,
}) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const calls: { url: string; token: string | undefined }[] = [];
  await page.route(uploadPath, async (route) => {
    calls.push({
      url: route.request().url(),
      token: route.request().headers().authorization,
    });
    await gate;
    await route.fulfill({ status: 201, json: attachment });
  });
  await selectPhoto(page);
  const form = page.getByRole('form', {
    name: 'Upload claim photos',
    exact: true,
  });
  await form.evaluate((form) => {
    form.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    form.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
  });
  await expect(form).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByLabel('Photos', { exact: true })).toBeDisabled();
  await expect(
    form.getByRole('button', { name: 'Upload photos', exact: true }),
  ).toHaveCount(0);
  await expect.poll(() => calls.length).toBe(1);
  expect(calls).toEqual([
    {
      url: `http://127.0.0.1:3002/api/claims/${attachment.claimId}/attachments`,
      token: 'Bearer fictional-upload-token',
    },
  ]);
  release();
  await expect(page.getByLabel('Upload confirmation count')).toHaveText('1');
  await expect(form).toHaveAttribute('aria-busy', 'false');
  await forceSubmit(page);
  expect(calls).toHaveLength(1);
});

for (const { status, message, correctable } of [
  {
    status: 400,
    message: 'Check the selected photo and try again.',
    correctable: true,
  },
  { status: 413, message: 'Photo must not exceed 5 MiB.', correctable: true },
  {
    status: 415,
    message: 'Choose a JPEG, PNG, or WebP photo.',
    correctable: true,
  },
  {
    status: 401,
    message: 'Your session could not be verified. Please sign in again.',
    correctable: false,
  },
  {
    status: 403,
    message: 'You do not have permission to upload photos to this claim.',
    correctable: false,
  },
  {
    status: 404,
    message:
      'The claim could not be found in your permitted scope. Refresh the claim before trying again.',
    correctable: false,
  },
  {
    status: 409,
    message:
      'The claim has changed or no longer accepts photos. Refresh the claim before trying again.',
    correctable: false,
  },
]) {
  test(`handles ${status} with ${correctable ? 'file correction' : 'refresh required'}`, async ({
    page,
  }) => {
    let fail = true;
    let calls = 0;
    await page.route(uploadPath, (route) => {
      calls++;
      return fail
        ? route.fulfill({ status })
        : route.fulfill({ status: 201, json: attachment });
    });
    await selectPhoto(page);
    await page
      .getByRole('button', { name: 'Upload photos', exact: true })
      .click();
    await expect(page.getByRole('alert')).toHaveText(message);
    await expect(
      page.getByRole('button', { name: 'Upload more photos', exact: true }),
    ).toHaveCount(0);
    await expect(page.getByLabel('Upload confirmation count')).toHaveText('0');
    fail = false;
    if (correctable) {
      await expect(page.getByLabel('Photos', { exact: true })).toBeEnabled();
      await page.getByLabel('Photos', { exact: true }).setInputFiles({
        name: 'corrected.png',
        mimeType: 'image/png',
        buffer: Buffer.from('corrected'),
      });
      await expect(page.getByRole('alert')).toHaveCount(0);
      await page
        .getByRole('button', { name: 'Upload photos', exact: true })
        .click();
      await expect(page.getByLabel('Upload confirmation count')).toHaveText(
        '1',
      );
    } else {
      await expect(page.getByLabel('Photos', { exact: true })).toBeDisabled();
      await expect(
        page.getByRole('button', { name: 'Upload photos', exact: true }),
      ).toHaveCount(0);
      await forceSubmit(page);
      expect(calls).toBe(1);
    }
  });
}

for (const mode of ['server', 'network', 'json', 'schema'] as const) {
  test(`treats ${mode} failure as unconfirmed and prevents retries`, async ({
    page,
  }) => {
    let calls = 0;
    await page.route(uploadPath, (route) => {
      calls++;
      switch (mode) {
        case 'network':
          return route.abort('failed');
        case 'server':
          return route.fulfill({ status: 503 });
        case 'json':
          return route.fulfill({
            status: 201,
            contentType: 'application/json',
            body: '{',
          });
        case 'schema':
          return route.fulfill({ status: 201, json: {} });
      }
    });
    await selectPhoto(page);
    await page
      .getByRole('button', { name: 'Upload photos', exact: true })
      .click();
    await expect(page.getByRole('alert')).toHaveText(
      'Unable to confirm photo upload. Refresh the photo list before trying again.',
    );
    await expect(
      page.getByRole('button', { name: 'Upload more photos', exact: true }),
    ).toHaveCount(0);
    await expect(page.getByLabel('Photos', { exact: true })).toBeDisabled();
    await forceSubmit(page);
    expect(calls).toBe(1);
    await expect(page.getByLabel('Upload confirmation count')).toHaveText('0');
  });
}

for (const size of [0, 5 * 1024 * 1024 + 1]) {
  test(`rechecks the ${size}-byte file when submission bypasses the disabled button`, async ({
    page,
  }) => {
    let calls = 0;
    await page.route(uploadPath, (route) => {
      calls++;
      return route.fulfill({ status: 201, json: attachment });
    });
    await page.getByLabel('Photos', { exact: true }).setInputFiles({
      name: 'invalid.png',
      mimeType: 'image/png',
      buffer: Buffer.alloc(size),
    });
    await forceSubmit(page);
    await expect(page.getByRole('alert')).toBeVisible();
    expect(calls).toBe(0);
  });
}

test('does not submit without a selected file even with a forced event', async ({
  page,
}) => {
  let calls = 0;
  await page.route(uploadPath, (route) => {
    calls++;
    return route.fulfill({ status: 201, json: attachment });
  });
  await forceSubmit(page);
  expect(calls).toBe(0);
  await expect(page.getByLabel('Upload confirmation count')).toHaveText('0');
});

for (const button of ['Unmount form', 'Change claim', 'Change token']) {
  test(`ignores late success after ${button}`, async ({ page }) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(uploadPath, async (route) => {
      await gate;
      await route.fulfill({ status: 201, json: attachment });
    });
    await selectPhoto(page);
    await page
      .getByRole('button', { name: 'Upload photos', exact: true })
      .click();
    await expect(
      page.getByRole('form', { name: 'Upload claim photos', exact: true }),
    ).toHaveAttribute('aria-busy', 'true');
    const response = page.waitForResponse(
      (res) =>
        res.url().endsWith('/attachments') && res.request().method() === 'POST',
    );
    await page.getByRole('button', { name: button, exact: true }).click();
    release();
    await (await response).finished();
    await page.evaluate(
      () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
    );
    await expect(page.getByLabel('Upload confirmation count')).toHaveText('0');
    await expect(
      page.getByText('Photo upload confirmed.', { exact: true }),
    ).toHaveCount(0);
    if (button !== 'Unmount form') {
      await expect(
        page.getByRole('button', { name: 'Upload photos', exact: true }),
      ).toHaveCount(0);
      await expect(page.getByLabel('Photos', { exact: true })).toBeEnabled();
    }
  });
}

test('automatically resets after each success and permits selecting the same filename again', async ({
  page,
}) => {
  let calls = 0;
  await page.route(uploadPath, (route) => {
    calls++;
    return route.fulfill({ status: 201, json: attachment });
  });
  const input = page.getByLabel('Photos', { exact: true });
  for (const expected of [1, 2]) {
    await selectPhoto(page);
    await page
      .getByRole('button', { name: 'Upload photos', exact: true })
      .click();
    await expect(page.getByLabel('Upload confirmation count')).toHaveText(
      String(expected),
    );
    await expect(input).toBeEnabled();
    await expect(input).toHaveValue('');
    expect(
      await input.evaluate(
        (element) => (element as HTMLInputElement).files?.length,
      ),
    ).toBe(0);
    await expect(
      page.getByRole('button', { name: 'Upload photos', exact: true }),
    ).toHaveCount(0);
    await expect(
      page
        .getByRole('form', { name: 'Upload claim photos', exact: true })
        .getByRole('status'),
    ).toHaveCount(0);
    await forceSubmit(page);
    expect(calls).toBe(expected);
  }
});

test('ignores a late failure after unmount', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(uploadPath, async (route) => {
    await gate;
    await route.fulfill({ status: 503 });
  });
  await selectPhoto(page);
  await page
    .getByRole('button', { name: 'Upload photos', exact: true })
    .click();
  await expect(
    page.getByRole('form', { name: 'Upload claim photos', exact: true }),
  ).toHaveAttribute('aria-busy', 'true');
  const response = page.waitForResponse(
    (res) =>
      res.url().endsWith('/attachments') && res.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Unmount form', exact: true }).click();
  release();
  await (await response).finished();
  await page.evaluate(
    () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
  );
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByLabel('Upload confirmation count')).toHaveText('0');
});
