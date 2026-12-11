import { describe, expect, it } from '@jest/globals';
import { processSubmissionSchema } from '../src/automation/process-submission.schema.js';
import type { ProcessSubmissionInput } from '../src/automation/process-submission.schema.js';

describe('Automation submission callback request schema', () => {
  const input: ProcessSubmissionInput = {
    eventId: '11111111-1111-4111-8111-111111111111',
  };

  it('accepts an event reference without changing its value', () => {
    expect(processSubmissionSchema.parse(input)).toEqual(input);
  });

  it.each([
    {},
    { eventId: '' },
    { eventId: 'invalid' },
    { eventId: 123 },
    { eventId: null },
    { eventId: ` ${input.eventId} ` },
  ])('rejects a missing or invalid event ID %j', (value) => {
    expect(processSubmissionSchema.safeParse(value).success).toBe(false);
  });

  it.each([
    { claimId: '22222222-2222-4222-8222-222222222222' },
    { storeId: '33333333-3333-4333-8333-333333333333' },
    { role: 'ADMIN' },
    { actorId: '44444444-4444-4444-8444-444444444444' },
    { title: 'Fictional replacement title' },
    { body: 'Fictional replacement message' },
    { data: { claimId: '22222222-2222-4222-8222-222222222222' } },
  ])('rejects extra content or identity fields %#', (extra) => {
    expect(
      processSubmissionSchema.safeParse({ ...input, ...extra }).success,
    ).toBe(false);
  });

  it.each([null, [], 'invalid', 123])(
    'rejects a non-object request %j',
    (value) => {
      expect(processSubmissionSchema.safeParse(value).success).toBe(false);
    },
  );
});
