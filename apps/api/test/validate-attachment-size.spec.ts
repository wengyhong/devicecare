import { describe, expect, it } from '@jest/globals';
import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import { MAX_ATTACHMENT_BYTES } from '../src/attachments/attachment-policy.js';
import { validateAttachmentSize } from '../src/attachments/validate-attachment-size.js';

describe('Photo byte-size validation', () => {
  it.each([1, 1024, MAX_ATTACHMENT_BYTES - 1, MAX_ATTACHMENT_BYTES])(
    'accepts %s bytes',
    (size) => {
      expect(validateAttachmentSize(size)).toBeUndefined();
    },
  );

  it.each([
    0,
    -1,
    0.5,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
  ])('rejects invalid byte count %s with 400', (size) => {
    expect(() => validateAttachmentSize(size)).toThrow(BadRequestException);
    expect(() => validateAttachmentSize(size)).toThrow(
      'Photo must contain at least one byte',
    );
    try {
      validateAttachmentSize(size);
    } catch (error) {
      expect(error).toMatchObject({ status: 400 });
    }
  });

  it.each([MAX_ATTACHMENT_BYTES + 1, MAX_ATTACHMENT_BYTES * 2])(
    'rejects %s bytes with 413',
    (size) => {
      expect(() => validateAttachmentSize(size)).toThrow(
        PayloadTooLargeException,
      );
      expect(() => validateAttachmentSize(size)).toThrow(
        'Photo must not exceed 5 MiB',
      );
      try {
        validateAttachmentSize(size);
      } catch (error) {
        expect(error).toMatchObject({ status: 413 });
      }
    },
  );
});
