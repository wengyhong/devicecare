import { describe, expect, it } from '@jest/globals';
import { isAttachmentMimeType } from '../src/attachments/attachment-policy.js';

describe('Attachment MIME-type guard', () => {
  it.each(['image/jpeg', 'image/png', 'image/webp'])(
    'accepts supported MIME type %s',
    (value) => {
      expect(isAttachmentMimeType(value)).toBe(true);
    },
  );

  it.each([
    { name: 'GIF', value: 'image/gif' },
    { name: 'SVG', value: 'image/svg+xml' },
    { name: 'PDF', value: 'application/pdf' },
    { name: 'generic binary', value: 'application/octet-stream' },
    { name: 'nonstandard JPEG alias', value: 'image/jpg' },
    { name: 'uppercase label', value: 'IMAGE/PNG' },
    { name: 'leading whitespace', value: ' image/png' },
    { name: 'trailing whitespace', value: 'image/png ' },
    { name: 'MIME parameters', value: 'image/png; charset=utf-8' },
    { name: 'empty string', value: '' },
    { name: 'null', value: null },
    { name: 'undefined', value: undefined },
    { name: 'number', value: 123 },
    { name: 'boolean', value: true },
    { name: 'array', value: ['image/png'] },
    { name: 'object', value: { mimeType: 'image/png' } },
  ])('rejects $name without coercion', ({ value }) => {
    expect(isAttachmentMimeType(value)).toBe(false);
  });
});
