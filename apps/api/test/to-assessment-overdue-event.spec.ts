import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from '@jest/globals';
import { toAssessmentOverdueEvent } from '../src/automation/to-assessment-overdue-event.js';

describe('Stored overdue assessment event mapping', () => {
  const row = {
    id: '11111111-1111-4111-8111-111111111111',
    claimId: '22222222-2222-4222-8222-222222222222',
    eventType: 'assessment.overdue',
    schemaVersion: 1,
    payload: {
      storeId: '33333333-3333-4333-8333-333333333333',
      deadlineAt: '2026-12-14T08:00:00.000Z',
    },
    occurredAt: new Date('2026-12-14T16:01:00.123+08:00'),
    leaseToken: 'fictional-internal-token',
  };

  it('uses the row identity and preserves both timestamps without exposing lease metadata', () => {
    expect(toAssessmentOverdueEvent(row)).toEqual({
      eventId: row.id,
      type: 'assessment.overdue',
      schemaVersion: 1,
      occurredAt: '2026-12-14T08:01:00.123Z',
      data: { claimId: row.claimId, ...row.payload },
    });
  });

  it.each([
    { eventType: 'claim.submitted' },
    { schemaVersion: 2 },
    { claimId: 'invalid' },
    { payload: { storeId: row.payload.storeId } },
    { payload: { ...row.payload, deadlineAt: 'invalid' } },
    { payload: { ...row.payload, claimId: row.id } },
  ])('rejects invalid stored data %#', (overrides) => {
    expect(() => toAssessmentOverdueEvent({ ...row, ...overrides })).toThrow(
      new BadRequestException('Invalid automation event'),
    );
  });
});
