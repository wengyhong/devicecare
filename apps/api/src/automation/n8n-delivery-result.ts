import type { DeliveryConfirmation } from './delivery-confirmation.schema.js';

export type DeliveryFailureReason =
  | 'timeout'
  | 'network'
  | 'http_error'
  | 'invalid_confirmation'
  | 'event_mismatch'
  | 'invalid_event';

export type N8nDeliveryResult =
  | { status: 'disabled' }
  | {
      status: 'processed';
      httpStatus: number;
      confirmation: DeliveryConfirmation;
    }
  | {
      status: 'failed';
      httpStatus: number | null;
      reason: DeliveryFailureReason;
      retryable: boolean;
    };
