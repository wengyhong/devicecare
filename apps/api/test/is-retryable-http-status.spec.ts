import { describe, expect, it } from '@jest/globals';
import { isRetryableHttpStatus } from '../src/automation/is-retryable-http-status.js';

describe('Automation HTTP retry policy', () => {
  it.each([408, 429, 500, 501, 503, 599])(
    'allows a bounded retry for status %s',
    (status) => {
      expect(isRetryableHttpStatus(status)).toBe(true);
    },
  );

  it.each([
    100, 199, 200, 204, 299, 300, 399, 400, 401, 403, 404, 407, 409, 422, 428,
    430, 499,
  ])('does not classify status %s as retryable', (status) => {
    expect(isRetryableHttpStatus(status)).toBe(false);
  });

  it.each([0, 99, 600, -1, 408.5, NaN, Infinity, -Infinity])(
    'rejects invalid HTTP status %s',
    (status) => {
      expect(() => isRetryableHttpStatus(status)).toThrow(
        new RangeError('HTTP status must be an integer between 100 and 599'),
      );
    },
  );
});
