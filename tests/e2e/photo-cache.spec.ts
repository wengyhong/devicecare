import { test, expect } from './helpers/auth-mock.js';

test.beforeEach(async ({ page }) => {
  // Import just the cache below, without App's unrelated session/health effects.
  await page.route('**/src/main.tsx*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: '',
    }),
  );
});

test('the byte cache shares pending downloads, reuses bytes and evicts the least recently used entry', async ({
  page,
}) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const path = '/src/attachments/photo-cache.ts';
    const { PhotoCache } = await import(path);
    const original = window.fetch;
    const calls: string[] = [];
    window.fetch = async (input) => {
      calls.push(String(input));
      return new Response(new Blob(['abc'], { type: 'image/png' }));
    };
    const cache = new PhotoCache(6);
    try {
      const [first, shared] = await Promise.all([
        cache.load('a', 'first'),
        cache.load('a', 'duplicate'),
      ]);
      await cache.load('b', 'second');
      await cache.load('a', 'renewed-signature'); // A is now most recently used.
      await cache.load('c', 'third'); // B is evicted.
      await cache.load('a', 'still-cached');
      await cache.load('b', 'second-again');
      cache.clear();
      await cache.load('a', 'after-clear');
      return { shared: first === shared, calls };
    } finally {
      cache.clear();
      window.fetch = original;
    }
  });
  expect(result).toEqual({
    shared: true,
    calls: ['first', 'second', 'third', 'second-again', 'after-clear'],
  });
});

test('failed or invalid downloads are never cached and clearing aborts an outstanding download', async ({
  page,
}) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const path = '/src/attachments/photo-cache.ts';
    const { PhotoCache } = await import(path);
    const original = window.fetch;
    let calls = 0;
    let aborted = false;
    const cache = new PhotoCache();
    window.fetch = async (_input, init) => {
      calls++;
      if (calls === 1) return new Response('expired', { status: 400 });
      if (calls === 2)
        return new Response('invalid', {
          headers: { 'Content-Type': 'text/html' },
        });
      if (calls === 3)
        return new Response(new Blob(['abc'], { type: 'image/png' }));
      return new Promise((_resolve, reject) =>
        init?.signal?.addEventListener('abort', () => {
          aborted = true;
          reject(new DOMException('Aborted', 'AbortError'));
        }),
      );
    };
    try {
      const rejected: boolean[] = [];
      for (let index = 0; index < 3; index++) {
        // Deliberately sequential: each retry checks whether the previous result was cached.
        const attempt = cache.load('a', 'signed-url');
        rejected.push(
          await attempt.then(
            () => false,
            () => true,
          ),
        );
      }
      const pending = cache.load('b', 'pending').catch(() => null);
      cache.clear();
      await pending;
      return { rejected, calls, aborted };
    } finally {
      cache.clear();
      window.fetch = original;
    }
  });
  expect(result).toEqual({
    rejected: [true, true, false],
    calls: 4,
    aborted: true,
  });
});
