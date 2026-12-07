import { describe, expect, it } from '@jest/globals';
import { completeActionSchema } from '../src/claims/complete-action.schema.js';

describe('Complete action request schema', () => {
  const input = {
    expectedVersion: 4,
    completionDetails: 'Fictional repair completed and device tested.',
  };

  it('trims surrounding whitespace while preserving internal formatting', () => {
    expect(
      completeActionSchema.parse({
        ...input,
        completionDetails:
          ' \n Device does not power on.\nCharging port is damaged. \t',
      }),
    ).toEqual({
      ...input,
      completionDetails: 'Device does not power on.\nCharging port is damaged.',
    });
  });

  it.each([1, 4000])(
    'accepts trimmed completionDetails length %s',
    (length) => {
      const completionDetails = 'x'.repeat(length);
      expect(
        completeActionSchema.parse({
          ...input,
          completionDetails: `  ${completionDetails}  `,
        }).completionDetails,
      ).toBe(completionDetails);
    },
  );

  it.each([1, 2_147_483_647])(
    'accepts expected version boundary %s',
    (expectedVersion) => {
      expect(completeActionSchema.parse({ ...input, expectedVersion })).toEqual(
        { ...input, expectedVersion },
      );
    },
  );

  it.each(['expectedVersion', 'completionDetails'])('requires %s', (field) => {
    const request = Object.fromEntries(
      Object.entries(input).filter(([key]) => key !== field),
    );
    expect(completeActionSchema.safeParse(request)).toMatchObject({
      success: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({ path: [field] }),
        ]),
      },
    });
  });

  it.each([
    { name: 'empty', completionDetails: '' },
    { name: 'spaces only', completionDetails: '   ' },
    { name: 'tabs and newlines only', completionDetails: '\t\n\r ' },
    { name: '4001 characters', completionDetails: 'x'.repeat(4001) },
    { name: 'null', completionDetails: null },
    { name: 'number', completionDetails: 123 },
    { name: 'boolean', completionDetails: true },
    { name: 'array', completionDetails: ['Fictional completionDetails'] },
    { name: 'object', completionDetails: {} },
  ])('rejects $name completionDetails', ({ completionDetails }) => {
    expect(
      completeActionSchema.safeParse({ ...input, completionDetails }).success,
    ).toBe(false);
  });

  it.each([
    null,
    '4',
    true,
    0,
    -1,
    1.5,
    2_147_483_648,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    [],
    {},
  ])('rejects invalid version %j without coercion', (expectedVersion) => {
    expect(
      completeActionSchema.safeParse({ ...input, expectedVersion }).success,
    ).toBe(false);
  });

  it.each([
    'claimId',
    'actorId',
    'staffId',
    'assessorId',
    'role',
    'storeId',
    'status',
    'version',
    'resolvedAt',
    'outcome',
  ])('rejects unexpected or server-owned field %s', (field) => {
    expect(
      completeActionSchema.safeParse({ ...input, [field]: 'unexpected' }),
    ).toMatchObject({
      success: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({ code: 'unrecognized_keys', keys: [field] }),
        ]),
      },
    });
  });

  it.each([null, undefined, [], 'not-an-object', 123])(
    'rejects non-object input %j',
    (request) => {
      expect(completeActionSchema.safeParse(request).success).toBe(false);
    },
  );
});
