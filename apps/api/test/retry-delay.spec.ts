import { describe, expect, it } from '@jest/globals';
import { getRetryDelayMs } from '../src/automation/retry-delay.js';
import { DEFAULT_DELIVERY_POLICY } from '../src/automation/automation-policy.js';

describe('Automation retry delay', () => {
  it.each([
    [1, 5_000],
    [2, 10_000],
    [3, 20_000],
    [4, 40_000],
    [5, 60_000],
    [6, 60_000],
    [1024, 60_000],
    [Number.MAX_SAFE_INTEGER, 60_000],
  ])(
    'returns %s failed attempt delay as %s milliseconds',
    (attempt, expected) => {
      expect(getRetryDelayMs(attempt)).toBe(expected);
    },
  );

  it('uses custom policy values and caps at the configured maximum', () => {
    const policy = {
      ...DEFAULT_DELIVERY_POLICY,
      retryBaseMs: 3,
      retryMaxMs: 10,
    };
    expect(
      [1, 2, 3, 4].map((attempt) => getRetryDelayMs(attempt, policy)),
    ).toEqual([3, 6, 10, 10]);
  });

  it('accepts equal positive base and maximum delays', () => {
    const policy = {
      ...DEFAULT_DELIVERY_POLICY,
      retryBaseMs: 1,
      retryMaxMs: 1,
    };
    expect(getRetryDelayMs(1, policy)).toBe(1);
    expect(getRetryDelayMs(100, policy)).toBe(1);
  });

  it('returns a safe finite result even when exponentiation exceeds the numeric range', () => {
    const policy = {
      ...DEFAULT_DELIVERY_POLICY,
      retryBaseMs: 1,
      retryMaxMs: Number.MAX_SAFE_INTEGER,
    };
    expect(getRetryDelayMs(Number.MAX_SAFE_INTEGER, policy)).toBe(
      Number.MAX_SAFE_INTEGER,
    );
  });

  it.each([0, -1, 1.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1])(
    'rejects invalid attempt number %s',
    (attempt) => {
      expect(() => getRetryDelayMs(attempt)).toThrow(
        new RangeError('Attempt number must be a positive safe integer'),
      );
    },
  );

  for (const field of ['retryBaseMs', 'retryMaxMs'] as const) {
    it.each([
      0,
      -1,
      1.5,
      NaN,
      Infinity,
      -Infinity,
      Number.MAX_SAFE_INTEGER + 1,
    ])(`rejects invalid ${field} %s`, (value) => {
      expect(() =>
        getRetryDelayMs(1, { ...DEFAULT_DELIVERY_POLICY, [field]: value }),
      ).toThrow(RangeError);
    });
  }

  it('rejects a base greater than the maximum', () => {
    expect(() =>
      getRetryDelayMs(1, {
        ...DEFAULT_DELIVERY_POLICY,
        retryBaseMs: 11,
        retryMaxMs: 10,
      }),
    ).toThrow(RangeError);
  });

  it('does not modify the supplied policy', () => {
    const policy = Object.freeze({ ...DEFAULT_DELIVERY_POLICY });
    expect(getRetryDelayMs(3, policy)).toBe(20_000);
    expect(policy).toEqual(DEFAULT_DELIVERY_POLICY);
  });
});
