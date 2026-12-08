import { describe, expect, it } from '@jest/globals';
import { detectAttachmentMimeType } from '../src/attachments/detect-attachment-mime-type.js';
import { MAX_ATTACHMENT_BYTES } from '../src/attachments/attachment-policy.js';

// Signature fixtures test detection, not complete image decoding or safety.
const jpeg = Buffer.from([255, 216, 255, 224, 0, 16, 74, 70, 73, 70, 0]);
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf1sAAAAASUVORK5CYII=',
  'base64',
);
const webp = Buffer.from(
  'UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA',
  'base64',
);

describe('Attachment content MIME detection', () => {
  it.each([
    { mime: 'image/jpeg', bytes: jpeg },
    { mime: 'image/png', bytes: png },
    { mime: 'image/webp', bytes: webp },
  ])('detects $mime from its contents', async ({ mime, bytes }) => {
    await expect(detectAttachmentMimeType(bytes)).resolves.toBe(mime);
  });

  it('accepts a Uint8Array view using only its actual bytes', async () => {
    const bytes = new Uint8Array(MAX_ATTACHMENT_BYTES + 10);
    bytes.set(jpeg, 2);
    await expect(
      detectAttachmentMimeType(bytes.subarray(2, 2 + jpeg.length)),
    ).resolves.toBe('image/jpeg');
  });

  it('allows the exact maximum byte length', async () => {
    const bytes = new Uint8Array(MAX_ATTACHMENT_BYTES);
    bytes.set(jpeg);
    await expect(detectAttachmentMimeType(bytes)).resolves.toBe('image/jpeg');
  });

  it.each([
    { name: 'GIF', bytes: Buffer.from('GIF89a\x01\x00\x01\x00') },
    { name: 'PDF', bytes: Buffer.from('%PDF-1.7\nFictional document') },
    {
      name: 'SVG',
      bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
    },
    {
      name: 'text',
      bytes: Buffer.from('Fictional text pretending to be a photo'),
    },
    { name: 'unknown binary', bytes: new Uint8Array([0, 1, 2, 3, 4]) },
    { name: 'partial PNG signature', bytes: png.subarray(0, 4) },
  ])('rejects $name with 415', async ({ bytes }) => {
    await expect(detectAttachmentMimeType(bytes)).rejects.toMatchObject({
      status: 415,
      message: 'Only JPEG, PNG, and WebP photos are supported',
    });
  });

  it('rejects empty input with 400', async () => {
    await expect(
      detectAttachmentMimeType(new Uint8Array()),
    ).rejects.toMatchObject({
      status: 400,
      message: 'Photo must contain at least one byte',
    });
  });

  it('rejects oversized input with 413 before inspecting its signature', async () => {
    const bytes = new Uint8Array(MAX_ATTACHMENT_BYTES + 1);
    await expect(detectAttachmentMimeType(bytes)).rejects.toMatchObject({
      status: 413,
      message: 'Photo must not exceed 5 MiB',
    });
  });
});
