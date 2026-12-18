import { describe, expect, it } from '@jest/globals';
import {
  claimSubmittedEventSchema,
  claimSubmittedPayloadSchema,
} from '../src/automation/claim-submitted-event.schema.js';
import type { ClaimSubmittedEvent } from '../src/automation/claim-submitted-event.schema.js';

describe('Claim submission automation event schema', () => {
  const event: ClaimSubmittedEvent = {
    eventId: '11111111-1111-4111-8111-111111111111',
    type: 'claim.submitted',
    schemaVersion: 1,
    occurredAt: '2026-12-10T04:00:00.000Z',
    data: {
      claimId: '22222222-2222-4222-8222-222222222222',
      storeId: '33333333-3333-4333-8333-333333333333',
    },
  };

  it('accepts the version-one event without changing its values', () => {
    expect(claimSubmittedEventSchema.parse(event)).toEqual(event);
  });

  it.each(Object.keys(event))('requires envelope field %s', (missing) => {
    const input = Object.fromEntries(
      Object.entries(event).filter(([key]) => key !== missing),
    );
    expect(claimSubmittedEventSchema.safeParse(input).success).toBe(false);
  });

  it.each(['claimId', 'storeId'])('requires nested field %s', (missing) => {
    const data = Object.fromEntries(
      Object.entries(event.data).filter(([key]) => key !== missing),
    );
    expect(
      claimSubmittedEventSchema.safeParse({ ...event, data }).success,
    ).toBe(false);
  });

  it.each([
    { ...event, notes: 'Fictional unexpected notes' },
    { ...event, data: { ...event.data, notes: 'Fictional unexpected notes' } },
  ])('rejects unexpected fields at either nesting level', (input) => {
    expect(claimSubmittedEventSchema.safeParse(input).success).toBe(false);
  });

  it.each(['invalid', '', 123, null])(
    'rejects invalid UUID value %j in every ID field',
    (value) => {
      for (const input of [
        { ...event, eventId: value },
        { ...event, data: { ...event.data, claimId: value } },
        { ...event, data: { ...event.data, storeId: value } },
      ]) {
        expect(claimSubmittedEventSchema.safeParse(input).success).toBe(false);
      }
    },
  );

  it.each([0, 2, '1', null])(
    'rejects schema version %j instead of coercing it',
    (schemaVersion) => {
      expect(
        claimSubmittedEventSchema.safeParse({ ...event, schemaVersion })
          .success,
      ).toBe(false);
    },
  );

  it.each(['CLAIM_SUBMITTED', 'claim.resolved', '', null])(
    'rejects event type %j',
    (type) => {
      expect(
        claimSubmittedEventSchema.safeParse({ ...event, type }).success,
      ).toBe(false);
    },
  );

  it.each(['2026-12-10T04:00:00Z', '2026-12-10T04:00:00.123Z'])(
    'accepts UTC instant %s',
    (occurredAt) => {
      expect(
        claimSubmittedEventSchema.safeParse({ ...event, occurredAt }).success,
      ).toBe(true);
    },
  );

  it.each([
    '2026-12-10',
    '2026-12-10T04:00:00',
    '2026-12-10T12:00:00+08:00',
    'invalid',
    null,
    123,
  ])('rejects a non-UTC or malformed timestamp %j', (occurredAt) => {
    expect(
      claimSubmittedEventSchema.safeParse({ ...event, occurredAt }).success,
    ).toBe(false);
  });

  it.each([null, [], 'invalid', 123])(
    'rejects non-object envelope and payload value %j',
    (value) => {
      expect(claimSubmittedEventSchema.safeParse(value).success).toBe(false);
      expect(
        claimSubmittedEventSchema.safeParse({ ...event, data: value }).success,
      ).toBe(false);
    },
  );
});

describe('Stored claim submission payload schema', () => {
  const storeId = '33333333-3333-4333-8333-333333333333';

  it('accepts the store reference without requiring the separately stored claim ID', () => {
    expect(claimSubmittedPayloadSchema.parse({ storeId })).toEqual({ storeId });
  });

  it.each([
    { storeId, claimId: '22222222-2222-4222-8222-222222222222' },
    { storeId, notes: 'Fictional unexpected notes' },
  ])('rejects fields outside the stored payload contract', (input) => {
    expect(claimSubmittedPayloadSchema.safeParse(input).success).toBe(false);
  });

  it.each([
    {},
    { storeId: 'invalid' },
    { storeId: null },
    { storeId: 123 },
    null,
    [],
    'invalid',
  ])('rejects invalid stored payload %j', (input) => {
    expect(claimSubmittedPayloadSchema.safeParse(input).success).toBe(false);
  });
});
