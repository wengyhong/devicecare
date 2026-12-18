import { describe, expect, it } from '@jest/globals';
import { DecisionOutcome } from '../src/generated/prisma/enums.js';
import {
  decisionRecordedEventSchema,
  decisionRecordedPayloadSchema,
} from '../src/automation/decision-recorded-event.schema.js';
import type { DecisionRecordedEvent } from '../src/automation/decision-recorded-event.schema.js';

const event: DecisionRecordedEvent = {
  eventId: '11111111-1111-4111-8111-111111111111',
  type: 'decision.recorded',
  schemaVersion: 1,
  occurredAt: '2026-12-18T04:00:00.000Z',
  data: {
    claimId: '22222222-2222-4222-8222-222222222222',
    storeId: '33333333-3333-4333-8333-333333333333',
    decisionId: '44444444-4444-4444-8444-444444444444',
    outcome: DecisionOutcome.REPAIR,
  },
};
const payload = {
  storeId: event.data.storeId,
  decisionId: event.data.decisionId,
  outcome: event.data.outcome,
};

describe('Decision-recorded event contract', () => {
  it.each(Object.values(DecisionOutcome))(
    'accepts outcome %s unchanged',
    (outcome) => {
      const input = { ...event, data: { ...event.data, outcome } };
      expect(decisionRecordedEventSchema.parse(input)).toEqual(input);
      expect(
        decisionRecordedPayloadSchema.parse({ ...payload, outcome }),
      ).toEqual({ ...payload, outcome });
    },
  );

  it.each(Object.keys(event))('requires envelope field %s', (missing) => {
    const input = Object.fromEntries(
      Object.entries(event).filter(([key]) => key !== missing),
    );
    expect(decisionRecordedEventSchema.safeParse(input).success).toBe(false);
  });

  it.each(Object.keys(event.data))('requires data field %s', (missing) => {
    const data = Object.fromEntries(
      Object.entries(event.data).filter(([key]) => key !== missing),
    );
    expect(
      decisionRecordedEventSchema.safeParse({ ...event, data }).success,
    ).toBe(false);
  });

  it.each(['invalid', '', null, 123])('rejects invalid IDs %j', (value) => {
    expect(
      decisionRecordedEventSchema.safeParse({ ...event, eventId: value })
        .success,
    ).toBe(false);
    for (const field of ['claimId', 'storeId', 'decisionId']) {
      expect(
        decisionRecordedEventSchema.safeParse({
          ...event,
          data: { ...event.data, [field]: value },
        }).success,
      ).toBe(false);
    }
  });

  it.each(['repair', 'APPROVED', '', null, 1])(
    'rejects outcome %j',
    (outcome) => {
      expect(
        decisionRecordedEventSchema.safeParse({
          ...event,
          data: { ...event.data, outcome },
        }).success,
      ).toBe(false);
      expect(
        decisionRecordedPayloadSchema.safeParse({ ...payload, outcome })
          .success,
      ).toBe(false);
    },
  );

  it.each([0, 2, '1', null])(
    'rejects unsupported version %j',
    (schemaVersion) => {
      expect(
        decisionRecordedEventSchema.safeParse({ ...event, schemaVersion })
          .success,
      ).toBe(false);
    },
  );

  it.each(['claim.submitted', 'DECISION_RECORDED', null])(
    'rejects event type %j',
    (type) => {
      expect(
        decisionRecordedEventSchema.safeParse({ ...event, type }).success,
      ).toBe(false);
    },
  );

  it.each(['2026-12-18T04:00:00Z', '2026-12-18T04:00:00.123Z'])(
    'accepts UTC timestamp %s',
    (occurredAt) => {
      expect(
        decisionRecordedEventSchema.safeParse({ ...event, occurredAt }).success,
      ).toBe(true);
    },
  );

  it.each([
    '2026-12-18',
    '2026-12-18T04:00:00',
    '2026-12-18T12:00:00+08:00',
    'invalid',
    null,
  ])('rejects non-UTC or invalid timestamp %j', (occurredAt) => {
    expect(
      decisionRecordedEventSchema.safeParse({ ...event, occurredAt }).success,
    ).toBe(false);
  });

  it.each([null, [], 'invalid', 123])(
    'rejects non-object input %j',
    (input) => {
      expect(decisionRecordedEventSchema.safeParse(input).success).toBe(false);
      expect(
        decisionRecordedEventSchema.safeParse({ ...event, data: input })
          .success,
      ).toBe(false);
      expect(decisionRecordedPayloadSchema.safeParse(input).success).toBe(
        false,
      );
    },
  );

  it('rejects extra envelope fields and private decision text', () => {
    expect(
      decisionRecordedEventSchema.safeParse({ ...event, extra: true }).success,
    ).toBe(false);
    expect(
      decisionRecordedEventSchema.safeParse({
        ...event,
        data: { ...event.data, rejectionReason: 'Fictional internal notes' },
      }).success,
    ).toBe(false);
  });
});

describe('Stored decision-recorded payload', () => {
  it('omits the separately stored claim ID', () => {
    expect(decisionRecordedPayloadSchema.parse(payload)).toEqual(payload);
    expect(decisionRecordedPayloadSchema.safeParse(event.data).success).toBe(
      false,
    );
  });

  it.each(Object.keys(payload))('requires field %s', (missing) => {
    const input = Object.fromEntries(
      Object.entries(payload).filter(([key]) => key !== missing),
    );
    expect(decisionRecordedPayloadSchema.safeParse(input).success).toBe(false);
  });

  it('rejects private notes and invalid stored references', () => {
    for (const extra of [
      { rejectionReason: 'Fictional internal notes' },
      { storeId: 'invalid' },
      { decisionId: 'invalid' },
    ]) {
      expect(
        decisionRecordedPayloadSchema.safeParse({ ...payload, ...extra })
          .success,
      ).toBe(false);
    }
  });
});
