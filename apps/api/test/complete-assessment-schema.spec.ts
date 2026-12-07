import { describe, expect, it } from '@jest/globals';
import { completeAssessmentSchema } from '../src/claims/complete-assessment.schema.js';

describe('Complete assessment request schema', () => {
  const input = {
    expectedVersion: 4,
    findings: 'Fictional device does not power on.',
  };

  it('trims surrounding whitespace while preserving internal formatting', () => {
    expect(
      completeAssessmentSchema.parse({
        ...input,
        findings: ' \n Device does not power on.\nCharging port is damaged. \t',
      }),
    ).toEqual({
      ...input,
      findings: 'Device does not power on.\nCharging port is damaged.',
    });
  });

  it.each([1, 4000])('accepts trimmed findings length %s', (length) => {
    const findings = 'x'.repeat(length);
    expect(
      completeAssessmentSchema.parse({ ...input, findings: `  ${findings}  ` })
        .findings,
    ).toBe(findings);
  });

  it.each([1, 2_147_483_647])(
    'accepts expected version boundary %s',
    (expectedVersion) => {
      expect(
        completeAssessmentSchema.parse({ ...input, expectedVersion }),
      ).toEqual({ ...input, expectedVersion });
    },
  );

  it.each(['expectedVersion', 'findings'])('requires %s', (field) => {
    const request = Object.fromEntries(
      Object.entries(input).filter(([key]) => key !== field),
    );
    expect(completeAssessmentSchema.safeParse(request)).toMatchObject({
      success: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({ path: [field] }),
        ]),
      },
    });
  });

  it.each([
    { name: 'empty', findings: '' },
    { name: 'spaces only', findings: '   ' },
    { name: 'tabs and newlines only', findings: '\t\n\r ' },
    { name: '4001 characters', findings: 'x'.repeat(4001) },
    { name: 'null', findings: null },
    { name: 'number', findings: 123 },
    { name: 'boolean', findings: true },
    { name: 'array', findings: ['Fictional findings'] },
    { name: 'object', findings: {} },
  ])('rejects $name findings', ({ findings }) => {
    expect(
      completeAssessmentSchema.safeParse({ ...input, findings }).success,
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
      completeAssessmentSchema.safeParse({ ...input, expectedVersion }).success,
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
  ])('rejects unexpected or server-owned field %s', (field) => {
    expect(
      completeAssessmentSchema.safeParse({ ...input, [field]: 'unexpected' }),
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
      expect(completeAssessmentSchema.safeParse(request).success).toBe(false);
    },
  );
});
