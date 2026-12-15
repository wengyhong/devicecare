import { BadRequestException } from '@nestjs/common';
import type { OutboxEvent } from '../generated/prisma/client.js';
import {
  assessmentOverdueEventSchema,
  assessmentOverduePayloadSchema,
} from './assessment-overdue-event.schema.js';
import type { AssessmentOverdueEvent } from './assessment-overdue-event.schema.js';

export function toAssessmentOverdueEvent(
  row: Pick<
    OutboxEvent,
    'id' | 'claimId' | 'eventType' | 'schemaVersion' | 'payload' | 'occurredAt'
  >,
): AssessmentOverdueEvent {
  const payload = assessmentOverduePayloadSchema.safeParse(row.payload);
  if (!payload.success)
    throw new BadRequestException('Invalid automation event');

  const result = assessmentOverdueEventSchema.safeParse({
    eventId: row.id,
    type: row.eventType,
    schemaVersion: row.schemaVersion,
    occurredAt: row.occurredAt.toISOString(),
    data: {
      claimId: row.claimId,
      storeId: payload.data.storeId,
      deadlineAt: payload.data.deadlineAt,
    },
  });
  if (!result.success)
    throw new BadRequestException('Invalid automation event');
  return result.data;
}
