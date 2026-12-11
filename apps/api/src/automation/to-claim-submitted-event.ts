import { BadRequestException } from '@nestjs/common';
import { OutboxEvent } from '../generated/prisma/client.js';
import {
  ClaimSubmittedEvent,
  claimSubmittedEventSchema,
  claimSubmittedPayloadSchema,
} from './claim-submitted-event.schema.js';

export function toClaimSubmittedEvent(
  row: Pick<
    OutboxEvent,
    'id' | 'claimId' | 'eventType' | 'schemaVersion' | 'payload' | 'occurredAt'
  >,
): ClaimSubmittedEvent {
  const payload = claimSubmittedPayloadSchema.safeParse(row.payload);
  if (!payload.success)
    throw new BadRequestException('Invalid automation event');

  const result = claimSubmittedEventSchema.safeParse({
    eventId: row.id,
    type: row.eventType,
    schemaVersion: row.schemaVersion,
    occurredAt: row.occurredAt.toISOString(),
    data: {
      claimId: row.claimId,
      storeId: payload.data.storeId,
    },
  });
  if (!result.success)
    throw new BadRequestException('Invalid automation event');
  return result.data;
}
