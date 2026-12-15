import { describe, expect, it } from '@jest/globals';
import { claimSummarySchema } from '../src/ai/claim-summary.schema.js';

describe('Claim summary output contract', () => {
  const summary = {
    overview: 'The claim is awaiting assessment.',
    keyEvents: ['The claim was submitted.'],
    outstandingAction: null,
  };

  it('accepts no key events and an explicit null for an unsupported action', () => {
    const input = { ...summary, keyEvents: [] };
    expect(claimSummarySchema.parse(input)).toEqual(input);
  });

  it('trims text and accepts the maximum supported lengths and event count', () => {
    const overview = 'x'.repeat(600);
    const detail = 'y'.repeat(240);
    const keyEvents = Array.from({ length: 5 }, () => detail);
    expect(
      claimSummarySchema.parse({
        overview: ` ${overview} `,
        keyEvents: keyEvents.map((entry) => ` ${entry} `),
        outstandingAction: ` ${detail} `,
      }),
    ).toEqual({ overview, keyEvents, outstandingAction: detail });
  });

  it.each([
    { overview: '   ' },
    { overview: 'x'.repeat(601) },
    { keyEvents: ['   '] },
    { keyEvents: ['x'.repeat(241)] },
    { keyEvents: ['1', '2', '3', '4', '5', '6'] },
    { keyEvents: ['Recorded event', 42] },
    { outstandingAction: '   ' },
    { outstandingAction: 'x'.repeat(241) },
    { outstandingAction: undefined },
    { status: 'APPROVED' },
  ])('rejects invalid or unexpected output %#', (overrides) => {
    expect(
      claimSummarySchema.safeParse({ ...summary, ...overrides }).success,
    ).toBe(false);
  });
});
