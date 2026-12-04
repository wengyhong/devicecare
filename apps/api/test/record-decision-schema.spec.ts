import { describe, expect, it } from '@jest/globals';
import { DecisionOutcome } from '../src/generated/prisma/enums.js';
import { recordDecisionSchema } from '../src/claims/record-decision.schema.js';

describe('Record decision request schema', () => {
  const requests = [
    { expectedVersion: 5, outcome: DecisionOutcome.REPAIR },
    { expectedVersion: 5, outcome: DecisionOutcome.REPLACEMENT },
    {
      expectedVersion: 5,
      outcome: DecisionOutcome.REJECTION,
      rejectionReason: 'Fictional policy excludes accidental damage.',
    },
  ];

  it.each(requests)('accepts the $outcome request shape', (input) => {
    expect(recordDecisionSchema.parse(input)).toEqual(input);
  });

  it('trims rejection reasons while preserving internal line breaks', () => {
    const result = recordDecisionSchema.parse({
      expectedVersion: 5,
      outcome: DecisionOutcome.REJECTION,
      rejectionReason: ' \nFictional policy reason.\nRecorded observation.\t ',
    });
    expect(result).toMatchObject({
      rejectionReason: 'Fictional policy reason.\nRecorded observation.',
    });
  });

  it.each([1, 2000])('accepts trimmed rejection reason length %s', (length) => {
    const rejectionReason = 'x'.repeat(length);
    expect(
      recordDecisionSchema.parse({
        expectedVersion: 5,
        outcome: DecisionOutcome.REJECTION,
        rejectionReason: ` ${rejectionReason} `,
      }),
    ).toMatchObject({ rejectionReason });
  });

  it.each([
    { name: 'missing', value: undefined },
    { name: 'empty', value: '' },
    { name: 'whitespace-only', value: ' \n\t ' },
    { name: 'overlong', value: 'x'.repeat(2001) },
    { name: 'null', value: null },
    { name: 'number', value: 123 },
    { name: 'boolean', value: true },
    { name: 'array', value: ['Fictional reason'] },
    { name: 'object', value: {} },
  ])('rejects a $name rejection reason', ({ value }) => {
    expect(
      recordDecisionSchema.safeParse({
        expectedVersion: 5,
        outcome: DecisionOutcome.REJECTION,
        rejectionReason: value,
      }).success,
    ).toBe(false);
  });

  it.each([DecisionOutcome.REPAIR, DecisionOutcome.REPLACEMENT])(
    'rejects rejectionReason on %s, including an empty value',
    (outcome) => {
      for (const rejectionReason of ['Fictional reason', '', null]) {
        expect(
          recordDecisionSchema.safeParse({
            expectedVersion: 5,
            outcome,
            rejectionReason,
          }),
        ).toMatchObject({
          success: false,
          error: {
            issues: expect.arrayContaining([
              expect.objectContaining({
                code: 'unrecognized_keys',
                keys: ['rejectionReason'],
              }),
            ]),
          },
        });
      }
    },
  );

  describe.each(requests)('$outcome common fields', (input) => {
    it.each([1, 2_147_483_647])(
      'accepts expected version boundary %s',
      (expectedVersion) => {
        expect(
          recordDecisionSchema.parse({ ...input, expectedVersion }),
        ).toEqual({ ...input, expectedVersion });
      },
    );
    it.each(['outcome', 'expectedVersion'])('requires %s', (field) => {
      const request = Object.fromEntries(
        Object.entries(input).filter(([key]) => key !== field),
      );
      expect(recordDecisionSchema.safeParse(request).success).toBe(false);
    });
    it.each([
      null,
      '5',
      true,
      0,
      -1,
      1.5,
      2_147_483_648,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ])(
      'rejects invalid expected version %j without coercion',
      (expectedVersion) => {
        expect(
          recordDecisionSchema.safeParse({ ...input, expectedVersion }).success,
        ).toBe(false);
      },
    );
    it.each([
      'claimId',
      'actorId',
      'decidedById',
      'role',
      'status',
      'resolvedAt',
      'version',
    ])('rejects unexpected or server-owned field %s', (field) => {
      expect(
        recordDecisionSchema.safeParse({ ...input, [field]: 'unexpected' }),
      ).toMatchObject({
        success: false,
        error: {
          issues: expect.arrayContaining([
            expect.objectContaining({
              code: 'unrecognized_keys',
              keys: [field],
            }),
          ]),
        },
      });
    });
  });

  it.each([undefined, null, '', 'repair', 'REFUND', 1, true, [], {}])(
    'rejects invalid outcome %j',
    (outcome) => {
      expect(
        recordDecisionSchema.safeParse({ expectedVersion: 5, outcome }).success,
      ).toBe(false);
    },
  );

  it.each([null, undefined, [], requests, 'not-an-object', 123])(
    'rejects a non-object request %j',
    (input) => {
      expect(recordDecisionSchema.safeParse(input).success).toBe(false);
    },
  );
});
