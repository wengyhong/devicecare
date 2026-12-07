import { describe, expect, it } from '@jest/globals';
import { assignAssessorSchema } from '../src/claims/assign-assessor.schema.js';

describe('Assessor assignment request schema', () => {
  const input = {
    assessorId: '11111111-1111-4111-8111-111111111111',
    expectedVersion: 1,
  };

  it.each([1, 2_147_483_647])(
    'accepts expected version boundary %s',
    (expectedVersion) => {
      expect(assignAssessorSchema.parse({ ...input, expectedVersion })).toEqual(
        {
          ...input,
          expectedVersion,
        },
      );
    },
  );

  it.each(Object.keys(input))('requires %s', (field) => {
    const request = Object.fromEntries(
      Object.entries(input).filter(([key]) => key !== field),
    );
    expect(assignAssessorSchema.safeParse(request)).toMatchObject({
      success: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({ path: [field] }),
        ]),
      },
    });
  });

  it.each([
    { field: 'assessorId', value: null },
    { field: 'assessorId', value: 123 },
    { field: 'assessorId', value: '' },
    { field: 'assessorId', value: 'not-a-uuid' },
    { field: 'assessorId', value: ` ${input.assessorId} ` },
    { field: 'assessorId', value: [input.assessorId] },
    { field: 'expectedVersion', value: null },
    { field: 'expectedVersion', value: '1' },
    { field: 'expectedVersion', value: true },
    { field: 'expectedVersion', value: 0 },
    { field: 'expectedVersion', value: -1 },
    { field: 'expectedVersion', value: 1.5 },
    { field: 'expectedVersion', value: 2_147_483_648 },
    { field: 'expectedVersion', value: Number.NaN },
    { field: 'expectedVersion', value: Number.POSITIVE_INFINITY },
  ])('rejects invalid $field=$value', ({ field, value }) => {
    expect(
      assignAssessorSchema.safeParse({ ...input, [field]: value }),
    ).toMatchObject({
      success: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({ path: [field] }),
        ]),
      },
    });
  });

  it.each([
    'claimId',
    'role',
    'actorId',
    'staffId',
    'storeId',
    'status',
    'version',
    'isActive',
  ])('rejects unexpected field %s', (field) => {
    expect(
      assignAssessorSchema.safeParse({ ...input, [field]: 'unexpected' }),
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
      expect(assignAssessorSchema.safeParse(request).success).toBe(false);
    },
  );
});
