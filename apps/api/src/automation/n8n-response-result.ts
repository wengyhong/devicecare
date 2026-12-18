import { deliveryConfirmationSchema } from './delivery-confirmation.schema.js';
import { isRetryableHttpStatus } from './is-retryable-http-status.js';
import { N8nDeliveryResult } from './n8n-delivery-result.js';

export function getN8nResponseResult(
  expectedEventId: string,
  httpStatus: number,
  body: unknown,
): N8nDeliveryResult {
  const retryable = isRetryableHttpStatus(httpStatus);

  if (httpStatus < 200 || httpStatus > 299) {
    return {
      status: 'failed',
      httpStatus,
      reason: 'http_error',
      retryable,
    };
  }

  const validate = deliveryConfirmationSchema.safeParse(body);

  if (!validate.success) {
    return {
      status: 'failed',
      httpStatus,
      reason: 'invalid_confirmation',
      retryable: false,
    };
  }

  if (validate.data.eventId !== expectedEventId) {
    return {
      status: 'failed',
      httpStatus,
      reason: 'event_mismatch',
      retryable: false,
    };
  }

  return {
    status: 'processed',
    httpStatus,
    confirmation: validate.data,
  };
}
