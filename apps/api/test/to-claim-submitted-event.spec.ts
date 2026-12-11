import { describe, expect, it } from '@jest/globals';
import { toClaimSubmittedEvent } from '../src/automation/to-claim-submitted-event.js';

describe('Submission event message mapping', () => {
  const row = {
    id: '11111111-1111-4111-8111-111111111111',
    claimId: '22222222-2222-4222-8222-222222222222',
    eventType: 'claim.submitted',
    schemaVersion: 1,
    payload: { storeId: '33333333-3333-4333-8333-333333333333' },
    occurredAt: new Date('2026-12-10T04:00:00.123Z'),
    leaseToken: '44444444-4444-4444-8444-444444444444',
    lastError: 'Fictional private diagnostic',
    attemptCount: 3,
    status: 'PROCESSING',
  };

  it('maps only the event contract without leaking delivery metadata or modifying its input', () => {
    const before = structuredClone(row);
    expect(toClaimSubmittedEvent(row)).toEqual({
      eventId: row.id,
      type: 'claim.submitted',
      schemaVersion: 1,
      occurredAt: '2026-12-10T04:00:00.123Z',
      data: { claimId: row.claimId, storeId: row.payload.storeId },
    });
    expect(row).toEqual(before);
  });

  it('rejects a payload that tries to provide a different claim identity', () => {
    expect(() =>
      toClaimSubmittedEvent({
        ...row,
        payload: {
          ...row.payload,
          claimId: '55555555-5555-4555-8555-555555555555',
        },
      }),
    ).toThrow('Invalid automation event');
  });
});
