import type { DeliveryFailureReason } from './n8n-delivery-result.js';

export type OutboxDispatchResult =
  | { status: 'disabled' }
  | { status: 'idle' }
  | { status: 'delivered'; eventId: string }
  | {
      status: 'attempt_failed';
      eventId: string;
      reason: DeliveryFailureReason;
    }
  | { status: 'lease_lost'; eventId: string };
