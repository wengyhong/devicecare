import { Inject, Injectable } from '@nestjs/common';
import {
  DEFAULT_DELIVERY_POLICY,
  N8N_DELIVERY_CONFIGURATION,
  N8nDeliveryConfiguration,
} from './automation-policy.js';
import { ClaimSubmittedEvent } from './claim-submitted-event.schema.js';
import { N8nDeliveryResult } from './n8n-delivery-result.js';
import { getN8nResponseResult } from './n8n-response-result.js';
import type { DeliveryFailureReason } from './n8n-delivery-result.js';
import { AssessmentOverdueEvent } from './assessment-overdue-event.schema.js';
import type { DecisionRecordedEvent } from './decision-recorded-event.schema.js';
@Injectable()
export class N8NWebhookClient {
  constructor(
    @Inject(N8N_DELIVERY_CONFIGURATION)
    private readonly configuration: Readonly<N8nDeliveryConfiguration> | null,
  ) {}

  async send(
    event: ClaimSubmittedEvent | AssessmentOverdueEvent | DecisionRecordedEvent,
  ): Promise<N8nDeliveryResult> {
    if (this.configuration === null) {
      return {
        status: 'disabled',
      };
    }

    const signal = AbortSignal.timeout(DEFAULT_DELIVERY_POLICY.timeoutMs);
    let httpStatus: number | null = null;

    try {
      const response = await fetch(this.configuration.webhookUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.configuration.webhookSecret}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(event),
        signal,
        redirect: 'error',
      });

      httpStatus = response.status;

      if (!response.ok) {
        await response.body?.cancel();
        return getN8nResponseResult(event.eventId, httpStatus, undefined);
      }

      const read: unknown = await response.json();

      return getN8nResponseResult(event.eventId, httpStatus, read);
    } catch (error) {
      let retryable = false;
      let reason: DeliveryFailureReason;
      if (signal.aborted) {
        reason = 'timeout';
        retryable = true;
      } else if (error instanceof SyntaxError) {
        reason = 'invalid_confirmation';
        retryable = false;
      } else {
        reason = 'network';
        retryable = true;
      }

      return {
        status: 'failed',
        httpStatus,
        reason,
        retryable,
      };
    }
  }

  isConfigured(): boolean {
    return this.configuration !== null;
  }
}
