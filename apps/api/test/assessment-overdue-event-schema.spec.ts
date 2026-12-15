import { describe, expect, it } from '@jest/globals';
import {
  assessmentOverdueEventSchema,
  assessmentOverduePayloadSchema,
} from '../src/automation/assessment-overdue-event.schema.js';

const event = {
  eventId: '11111111-1111-4111-8111-111111111111',
  type: 'assessment.overdue',
  schemaVersion: 1,
  occurredAt: '2026-12-14T08:01:00.000Z',
  data: {
    claimId: '22222222-2222-4222-8222-222222222222',
    storeId: '33333333-3333-4333-8333-333333333333',
    deadlineAt: '2026-12-14T08:00:00.000Z',
  },
};

describe('Overdue assessment event contract', () => {
  it('preserves the distinct detection time and assessment deadline', () => {
    expect(assessmentOverdueEventSchema.parse(event)).toEqual(event);
  });

  it.each([
    { ...event, type: 'claim.submitted' },
    { ...event, schemaVersion: 2 },
    { ...event, eventId: 'invalid' },
    { ...event, occurredAt: '2026-12-14T08:01:00' },
    { ...event, leaseToken: 'internal-lease' },
    { ...event, data: { ...event.data, claimId: 'invalid' } },
    { ...event, data: { ...event.data, storeId: 'invalid' } },
    { ...event, data: { ...event.data, deadlineAt: '2026-12-14' } },
    { ...event, data: { ...event.data, deadlineAt: undefined } },
    {
      ...event,
      data: { ...event.data, recipient: 'fictional@example.invalid' },
    },
  ])('rejects an invalid delivery event %#', (input) => {
    expect(assessmentOverdueEventSchema.safeParse(input).success).toBe(false);
  });

  it('stores the store ID and deadline without duplicating the claim ID', () => {
    const payload = {
      storeId: event.data.storeId,
      deadlineAt: event.data.deadlineAt,
    };
    expect(assessmentOverduePayloadSchema.parse(payload)).toEqual(payload);
    expect(assessmentOverduePayloadSchema.safeParse(event.data).success).toBe(
      false,
    );
  });
});
