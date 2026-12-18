import { BadRequestException } from '@nestjs/common';
import type { OutboxEvent } from '../generated/prisma/client.js';
import {
  decisionRecordedEventSchema,
  decisionRecordedPayloadSchema,
} from './decision-recorded-event.schema.js';
import type { DecisionRecordedEvent } from './decision-recorded-event.schema.js';

export function toDecisionRecordedEvent(
  row: Pick<
    OutboxEvent,
    'id' | 'claimId' | 'eventType' | 'schemaVersion' | 'payload' | 'occurredAt'
  >,
): DecisionRecordedEvent {
  const payload = decisionRecordedPayloadSchema.safeParse(row.payload);
  if (!payload.success || !Number.isFinite(row.occurredAt.getTime()))
    throw new BadRequestException('Invalid automation event');
  const result = decisionRecordedEventSchema.safeParse({
    eventId: row.id,
    type: row.eventType,
    schemaVersion: row.schemaVersion,
    occurredAt: row.occurredAt.toISOString(),
    data: { claimId: row.claimId, ...payload.data },
  });
  if (!result.success)
    throw new BadRequestException('Invalid automation event');
  return result.data;
}
