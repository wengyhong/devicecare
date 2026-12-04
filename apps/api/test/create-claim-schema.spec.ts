import { describe, expect, it } from '@jest/globals';
import { createClaimSchema } from '../src/claims/create-claim.schema.js';

describe('Claim submission schema', () => {
  const input = {
    purchaseRecordId: '11111111-1111-4111-8111-111111111111',
    type: 'WARRANTY',
    description: ' Fictional device will not power on. ',
  };

  it.each(['RETURN', 'WARRANTY'])(
    'accepts %s and trims the description',
    (type) => {
      expect(createClaimSchema.parse({ ...input, type })).toEqual({
        ...input,
        type,
        description: 'Fictional device will not power on.',
      });
    },
  );

  it.each([1, 2000])('accepts trimmed description length %s', (length) => {
    const description = 'A'.repeat(length);
    expect(
      createClaimSchema.parse({ ...input, description: ` ${description} ` })
        .description,
    ).toBe(description);
  });

  it('preserves line breaks within a description', () => {
    const description =
      'Power button does not respond.\nCharger indicator lights up.';
    expect(createClaimSchema.parse({ ...input, description }).description).toBe(
      description,
    );
  });

  it.each(Object.keys(input))('requires %s', (field) => {
    const request = Object.fromEntries(
      Object.entries(input).filter(([key]) => key !== field),
    );
    expect(createClaimSchema.safeParse(request)).toMatchObject({
      success: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({ path: [field] }),
        ]),
      },
    });
  });

  it.each([
    { field: 'purchaseRecordId', value: null },
    { field: 'purchaseRecordId', value: 123 },
    { field: 'purchaseRecordId', value: 'not-a-uuid' },
    { field: 'purchaseRecordId', value: ` ${input.purchaseRecordId} ` },
    { field: 'type', value: null },
    { field: 'type', value: 123 },
    { field: 'type', value: 'warranty' },
    { field: 'type', value: 'RETURN ' },
    { field: 'type', value: 'REPAIR' },
    { field: 'description', value: null },
    { field: 'description', value: 123 },
    { field: 'description', value: [] },
    { field: 'description', value: '' },
    { field: 'description', value: ' \t\r\n ' },
    { field: 'description', value: 'A'.repeat(2001) },
  ])('rejects invalid $field=$value', ({ field, value }) => {
    expect(
      createClaimSchema.safeParse({ ...input, [field]: value }),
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
    'status',
    'submittedById',
    'staffId',
    'storeId',
    'evaluationDate',
    'eligible',
    'role',
    'createdAt',
    'version',
    'assignedAssessorId',
  ])('rejects browser-supplied server-owned field %s', (field) => {
    expect(
      createClaimSchema.safeParse({ ...input, [field]: 'unexpected' }),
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
    'rejects non-object request %j',
    (request) => {
      expect(createClaimSchema.safeParse(request).success).toBe(false);
    },
  );
});
