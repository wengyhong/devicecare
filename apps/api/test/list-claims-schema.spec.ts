import { describe, expect, it } from '@jest/globals';
import { listClaimsSchema } from '../src/claims/list-claims.schema.js';
import { ClaimStatus } from '../src/generated/prisma/enums.js';

describe('Claim-list query schema', () => {
  it('defaults pagination and leaves the status filter absent', () => {
    expect(listClaimsSchema.parse({})).toEqual({ page: 1, pageSize: 20 });
  });

  it('converts URL query strings to numeric pagination values', () => {
    expect(
      listClaimsSchema.parse({
        page: '2',
        pageSize: '50',
        status: 'SUBMITTED',
      }),
    ).toEqual({ page: 2, pageSize: 50, status: ClaimStatus.SUBMITTED });
  });

  it.each([
    { input: { page: '3' }, expected: { page: 3, pageSize: 20 } },
    { input: { pageSize: '5' }, expected: { page: 1, pageSize: 5 } },
  ])('defaults only omitted fields for $input', ({ input, expected }) => {
    expect(listClaimsSchema.parse(input)).toEqual(expected);
  });

  it.each([
    { field: 'page', value: '1', expected: 1 },
    { field: 'page', value: '10000', expected: 10_000 },
    { field: 'pageSize', value: '1', expected: 1 },
    { field: 'pageSize', value: '100', expected: 100 },
  ] as const)(
    'accepts $field boundary $value',
    ({ field, value, expected }) => {
      expect(listClaimsSchema.parse({ [field]: value })[field]).toBe(expected);
    },
  );

  it.each([
    { field: 'page', value: '0' },
    { field: 'page', value: '-1' },
    { field: 'page', value: '1.5' },
    { field: 'page', value: '10001' },
    { field: 'pageSize', value: '0' },
    { field: 'pageSize', value: '-1' },
    { field: 'pageSize', value: '1.5' },
    { field: 'pageSize', value: '101' },
    { field: 'page', value: '' },
    { field: 'page', value: ' ' },
    { field: 'pageSize', value: '' },
    { field: 'pageSize', value: ' ' },
    { field: 'page', value: 'invalid' },
    { field: 'pageSize', value: 'invalid' },
    { field: 'page', value: 'Infinity' },
    { field: 'pageSize', value: 'NaN' },
    { field: 'page', value: ['1', '2'] },
    { field: 'pageSize', value: ['10', '20'] },
    { field: 'page', value: null },
    { field: 'pageSize', value: null },
  ])('rejects invalid $field=$value', ({ field, value }) => {
    expect(listClaimsSchema.safeParse({ [field]: value })).toMatchObject({
      success: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({ path: [field] }),
        ]),
      },
    });
  });

  it.each(Object.values(ClaimStatus))('accepts status %s', (status) => {
    expect(listClaimsSchema.parse({ status })).toEqual({
      page: 1,
      pageSize: 20,
      status,
    });
  });

  it.each([
    '',
    'submitted',
    'SUBMITTED ',
    'UNKNOWN',
    null,
    ['SUBMITTED', 'RESOLVED'],
  ])('rejects invalid status %j', (status) => {
    expect(listClaimsSchema.safeParse({ status }).success).toBe(false);
  });

  it.each([
    'role',
    'staffId',
    'submittedById',
    'storeIds',
    'storeId',
    'assignedAssessorId',
  ])('rejects client-supplied scope field %s', (field) => {
    expect(listClaimsSchema.safeParse({ [field]: 'unexpected' })).toMatchObject(
      {
        success: false,
        error: {
          issues: expect.arrayContaining([
            expect.objectContaining({
              code: 'unrecognized_keys',
              keys: [field],
            }),
          ]),
        },
      },
    );
  });

  it.each([null, undefined, [], 'page=1'])(
    'rejects non-object query %j',
    (input) => {
      expect(listClaimsSchema.safeParse(input).success).toBe(false);
    },
  );
});
