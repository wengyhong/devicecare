import { describe, expect, it } from '@jest/globals';
import { beginAssessmentSchema } from '../src/claims/begin-assessment.schema.js';

describe('Begin assessment request schema', () => {
  it.each([1, 2_147_483_647])(
    'accepts expected version boundary %s',
    (expectedVersion) => {
      expect(beginAssessmentSchema.parse({ expectedVersion })).toEqual({
        expectedVersion,
      });
    },
  );

  it('requires the version the caller last viewed', () => {
    expect(beginAssessmentSchema.safeParse({})).toMatchObject({
      success: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({ path: ['expectedVersion'] }),
        ]),
      },
    });
  });

  it.each([
    null,
    '1',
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
    expect(beginAssessmentSchema.safeParse({ expectedVersion }).success).toBe(
      false,
    );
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
  ])('rejects unexpected or server-owned field %s', (field) => {
    expect(
      beginAssessmentSchema.safeParse({
        expectedVersion: 1,
        [field]: 'unexpected',
      }),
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
    (input) => {
      expect(beginAssessmentSchema.safeParse(input).success).toBe(false);
    },
  );
});
