import { test, expect } from './helpers/auth-mock.js';

for (const { size, expected } of [
  { size: 0, expected: 'Choose a photo that is not empty.' },
  { size: 1, expected: null },
  { size: 5 * 1024 * 1024 - 1, expected: null },
  { size: 5 * 1024 * 1024, expected: null },
  { size: 5 * 1024 * 1024 + 1, expected: 'Photo must not exceed 5 MiB.' },
  { size: 10 * 1024 * 1024, expected: 'Photo must not exceed 5 MiB.' },
]) {
  test(`validates a real browser File containing ${size} bytes`, async ({
    page,
  }) => {
    await page.goto('/');
    const result = await page.evaluate(async (size) => {
      const path = '/src/attachments/validate-photo-size.ts';
      const { validatePhotoSize } = await import(path);
      const file = new File([new Uint8Array(size)], 'fictional-photo.png', {
        type: 'image/png',
      });
      return validatePhotoSize(file);
    }, size);
    expect(result).toBe(expected);
  });
}
