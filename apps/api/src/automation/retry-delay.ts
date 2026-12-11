import {
  DEFAULT_DELIVERY_POLICY,
  DeliveryPolicy,
} from './automation-policy.js';

export function getRetryDelayMs(
  attemptNumber: number,
  policy: Readonly<DeliveryPolicy> = DEFAULT_DELIVERY_POLICY,
): number {
  if (!Number.isSafeInteger(attemptNumber) || attemptNumber < 1) {
    throw new RangeError('Attempt number must be a positive safe integer');
  }
  if (
    !Number.isSafeInteger(policy.retryBaseMs) ||
    !Number.isSafeInteger(policy.retryMaxMs) ||
    policy.retryBaseMs < 1 ||
    policy.retryMaxMs < 1 ||
    policy.retryBaseMs > policy.retryMaxMs
  ) {
    throw new RangeError(
      'Retry delays must be positive safe integers with base <= maximum',
    );
  }

  return Math.min(
    policy.retryBaseMs * 2 ** (attemptNumber - 1),
    policy.retryMaxMs,
  );
}
