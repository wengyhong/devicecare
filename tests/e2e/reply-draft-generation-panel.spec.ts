import { resolve } from 'node:path';
import { test, expect } from './helpers/auth-mock.js';
import { fictionalReplyDraft as draft } from './fixtures/reply-draft-data.js';

const endpoint = 'http://127.0.0.1:3002/api/claims/*/reply-drafts';
const previewEndpoint = `${endpoint}/preview`;
const preview = { ...draft, previewToken: 'fictional-preview-token' };

const panel = (page: import('@playwright/test').Page) =>
  page.getByRole('region', { name: 'Customer reply drafts', exact: true });
const unsaved = (page: import('@playwright/test').Page) =>
  panel(page).getByRole('article', {
    name: 'Unsaved reply draft',
    exact: true,
  });
async function generate(page: import('@playwright/test').Page) {
  await panel(page)
    .getByRole('button', { name: 'Generate reply draft', exact: true })
    .click();
  await expect(unsaved(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  const path = resolve(
    'tests/e2e/fixtures/reply-drafts-panel-harness.tsx',
  ).replaceAll('\\', '/');
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `import ${JSON.stringify(`/@fs/${path.replace(/^\/+/, '')}`)};`,
    }),
  );
  await page.route(endpoint, (route) => route.fulfill({ json: [] }));
  await page.route(previewEndpoint, (route) =>
    route.fulfill({ json: preview }),
  );
});

test('generation previews without saving, then Save persists the selected preview without another AI request', async ({
  page,
}) => {
  let generated = 0;
  let saved = false;
  let writes = 0;
  let reads = 0;
  await page.route(previewEndpoint, (route) => {
    generated++;
    return route.fulfill({ json: preview });
  });
  await page.route(endpoint, (route) => {
    if (route.request().method() === 'POST') {
      writes++;
      expect(route.request().postDataJSON()).toEqual({
        previewToken: preview.previewToken,
      });
      expect(route.request().headers().authorization).toBe(
        'Bearer fictional-drafts-token',
      );
      saved = true;
      return route.fulfill({ status: 201, json: draft });
    }
    reads++;
    return route.fulfill({
      json: saved ? [{ ...draft, isOutdated: false }] : [],
    });
  });
  await page.goto('/');
  await expect(panel(page).getByText('No reply drafts saved.')).toBeVisible();
  const before = reads;
  await generate(page);
  expect(writes).toBe(0);
  expect(reads).toBe(before);
  await expect(
    unsaved(page).getByRole('button', { name: 'Copy reply' }),
  ).toHaveCount(0);
  await expect(
    unsaved(page).getByRole('button', { name: 'Mark as reviewed' }),
  ).toHaveCount(0);
  await unsaved(page)
    .getByRole('button', { name: 'Save draft', exact: true })
    .click();
  await expect(unsaved(page)).toHaveCount(0);
  await expect(
    panel(page).getByRole('article', { name: draft.subject, exact: true }),
  ).toBeVisible();
  await expect(
    panel(page).getByText('Pending review', { exact: true }),
  ).toBeVisible();
  expect(writes).toBe(1);
  expect(generated).toBe(1);
  expect(reads).toBe(before + 1);
  await expect(page.getByLabel('Form submits')).toHaveText('0');
});

test('discarding a preview makes no write and permits another generation', async ({
  page,
}) => {
  let writes = 0;
  await page.route(endpoint, (route) => {
    if (route.request().method() === 'POST') writes++;
    return route.fulfill({ json: [] });
  });
  await page.goto('/');
  await generate(page);
  await unsaved(page)
    .getByRole('button', { name: 'Discard draft', exact: true })
    .click();
  await expect(unsaved(page)).toHaveCount(0);
  await generate(page);
  expect(writes).toBe(0);
});

test('blocks concurrent generation and duplicate save clicks while each request is pending', async ({
  page,
}) => {
  let releasePreview!: () => void;
  let releaseSave!: () => void;
  const generating = new Promise<void>((resolve) => {
    releasePreview = resolve;
  });
  const saving = new Promise<void>((resolve) => {
    releaseSave = resolve;
  });
  let previews = 0;
  let writes = 0;
  await page.route(previewEndpoint, async (route) => {
    previews++;
    await generating;
    await route.fulfill({ json: preview });
  });
  await page.route(endpoint, async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: [] });
    writes++;
    await saving;
    return route.fulfill({ status: 201, json: draft });
  });
  await page.goto('/');
  const button = panel(page).getByRole('button', {
    name: 'Generate reply draft',
    exact: true,
  });
  await expect(button).toBeEnabled();
  await button.evaluate((node) => {
    (node as HTMLButtonElement).click();
    (node as HTMLButtonElement).click();
  });
  await expect.poll(() => previews).toBe(1);
  await expect(
    panel(page).getByRole('button', { name: 'Refresh drafts', exact: true }),
  ).toBeDisabled();
  releasePreview();
  await expect(unsaved(page)).toBeVisible();
  await unsaved(page)
    .getByRole('button', { name: 'Save draft', exact: true })
    .evaluate((node) => {
      (node as HTMLButtonElement).click();
      (node as HTMLButtonElement).click();
    });
  try {
    await expect.poll(() => writes).toBe(1);
    await expect(
      unsaved(page).getByRole('button', { name: 'Saving draft', exact: false }),
    ).toBeDisabled();
    await expect(
      unsaved(page).getByRole('button', { name: 'Discard draft', exact: true }),
    ).toBeDisabled();
    await expect(
      panel(page).getByRole('button', { name: 'Refresh drafts', exact: true }),
    ).toBeDisabled();
  } finally {
    releaseSave();
  }
  await expect(unsaved(page)).toHaveCount(0);
  expect(previews).toBe(1);
  expect(writes).toBe(1);
});

for (const status of [400, 401, 403, 404, 409, 502, 503]) {
  test(`generation HTTP ${status} leaves no saved draft and can recover after refresh`, async ({
    page,
  }) => {
    let failed = true;
    let writes = 0;
    await page.route(previewEndpoint, (route) =>
      failed ? route.fulfill({ status }) : route.fulfill({ json: preview }),
    );
    await page.route(endpoint, (route) => {
      if (route.request().method() === 'POST') writes++;
      return route.fulfill({ json: [] });
    });
    await page.goto('/');
    await panel(page)
      .getByRole('button', { name: 'Generate reply draft', exact: true })
      .click();
    await expect(panel(page).getByRole('alert')).toBeVisible();
    await expect(unsaved(page)).toHaveCount(0);
    failed = false;
    await panel(page)
      .getByRole('button', { name: 'Refresh drafts', exact: true })
      .click();
    await generate(page);
    expect(writes).toBe(0);
  });
}

for (const failure of ['network', 'invalid JSON', 'invalid schema']) {
  test(`generation ${failure} is reported without creating a draft`, async ({
    page,
  }) => {
    await page.route(previewEndpoint, (route) => {
      if (failure === 'network') return route.abort('failed');
      if (failure === 'invalid JSON')
        return route.fulfill({ contentType: 'application/json', body: '{' });
      return route.fulfill({ json: { ...preview, previewToken: '' } });
    });
    await page.goto('/');
    await panel(page)
      .getByRole('button', { name: 'Generate reply draft', exact: true })
      .click();
    await expect(panel(page).getByRole('alert')).toHaveText(
      'Unable to generate a reply draft. Please try again.',
    );
    await expect(unsaved(page)).toHaveCount(0);
  });
}

test('a stale preview can be regenerated directly after a Save conflict', async ({
  page,
}) => {
  let previews = 0;
  await page.route(previewEndpoint, (route) => {
    previews++;
    return route.fulfill({
      json: { ...preview, claimVersion: draft.claimVersion + previews },
    });
  });
  await page.route(endpoint, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: [] })
      : route.fulfill({ status: 409 }),
  );
  await page.goto('/');
  await generate(page);
  await unsaved(page)
    .getByRole('button', { name: 'Save draft', exact: true })
    .click();
  await expect(panel(page).getByRole('alert')).toContainText(
    'The claim changed.',
  );
  await generate(page);
  await expect(panel(page).getByRole('alert')).toHaveCount(0);
  expect(previews).toBe(2);
});

test('a lost Save response retains the same preview for an idempotent manual retry', async ({
  page,
}) => {
  let writes = 0;
  const tokens: string[] = [];
  await page.route(endpoint, (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({
        json: writes ? [{ ...draft, isOutdated: false }] : [],
      });
    writes++;
    tokens.push(route.request().postDataJSON().previewToken);
    if (writes === 1) return route.abort('failed');
    return route.fulfill({ status: 201, json: draft });
  });
  await page.goto('/');
  await generate(page);
  await unsaved(page)
    .getByRole('button', { name: 'Save draft', exact: true })
    .click();
  await expect(panel(page).getByRole('alert')).toContainText(
    'Unable to confirm the draft was saved.',
  );
  await expect(unsaved(page)).toBeVisible();
  await unsaved(page)
    .getByRole('button', { name: 'Save draft', exact: true })
    .click();
  await expect(unsaved(page)).toHaveCount(0);
  await expect(panel(page).getByRole('article')).toHaveCount(1);
  expect(tokens).toEqual([preview.previewToken, preview.previewToken]);
});

for (const status of [400, 401, 403, 404, 409, 503]) {
  test(`Save HTTP ${status} preserves the unsaved preview and allows discarding it`, async ({
    page,
  }) => {
    await page.route(endpoint, (route) =>
      route.request().method() === 'GET'
        ? route.fulfill({ json: [] })
        : route.fulfill({ status }),
    );
    await page.goto('/');
    await generate(page);
    await unsaved(page)
      .getByRole('button', { name: 'Save draft', exact: true })
      .click();
    await expect(panel(page).getByRole('alert')).toBeVisible();
    await expect(unsaved(page)).toBeVisible();
    await unsaved(page)
      .getByRole('button', { name: 'Discard draft', exact: true })
      .click();
    await expect(unsaved(page)).toHaveCount(0);
    await expect(panel(page).getByRole('alert')).toHaveCount(0);
  });
}

for (const action of [
  'Change claim',
  'Change session',
  'Sign out',
  'Close drafts',
]) {
  test(`discards an unsaved preview after ${action}`, async ({ page }) => {
    await page.goto('/');
    await generate(page);
    await page.getByRole('button', { name: action, exact: true }).click();
    await expect(unsaved(page)).toHaveCount(0);
  });
}

for (const operation of ['generation', 'saving']) {
  test(`ignores late ${operation} results after closing the claim`, async ({
    page,
  }) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const target = operation === 'generation' ? previewEndpoint : endpoint;
    await page.route(target, async (route) => {
      if (operation === 'saving' && route.request().method() === 'GET')
        return route.fulfill({ json: [] });
      await gate;
      await route
        .fulfill({
          status: operation === 'generation' ? 200 : 201,
          json: operation === 'generation' ? preview : draft,
        })
        .catch(() => {});
    });
    await page.goto('/');
    if (operation === 'saving') {
      await generate(page);
      await unsaved(page)
        .getByRole('button', { name: 'Save draft', exact: true })
        .click();
    } else
      await panel(page)
        .getByRole('button', { name: 'Generate reply draft', exact: true })
        .click();
    await expect(panel(page)).toHaveAttribute('aria-busy', 'true');
    await page
      .getByRole('button', { name: 'Close drafts', exact: true })
      .click();
    release();
    await expect(panel(page)).toHaveCount(0);
  });
}
