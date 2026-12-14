import { describe, expect, it } from '@jest/globals';
import { listOutboxEventsSchema } from '../src/automation/list-outbox-events.schema.js';
import { OutboxStatus } from '../src/generated/prisma/enums.js';

describe('Outbox event-list query schema', () => {
  it('defaults to the first page of failed events', () => {
    expect(listOutboxEventsSchema.parse({})).toEqual({
      page: 1,
      pageSize: 20,
      status: OutboxStatus.FAILED,
    });
  });

  it('converts query strings and preserves an explicit status', () => {
    expect(
      listOutboxEventsSchema.parse({
        page: '2',
        pageSize: '50',
        status: 'PROCESSING',
      }),
    ).toEqual({ page: 2, pageSize: 50, status: OutboxStatus.PROCESSING });
  });

  it.each([
    {
      input: { page: '3' },
      expected: { page: 3, pageSize: 20, status: OutboxStatus.FAILED },
    },
    {
      input: { pageSize: '5' },
      expected: { page: 1, pageSize: 5, status: OutboxStatus.FAILED },
    },
    {
      input: { status: OutboxStatus.PENDING },
      expected: { page: 1, pageSize: 20, status: OutboxStatus.PENDING },
    },
  ])(
    'defaults omitted fields without overwriting explicit input %#',
    ({ input, expected }) => {
      expect(listOutboxEventsSchema.parse(input)).toEqual(expected);
    },
  );

  it.each([
    { field: 'page', value: '1', expected: 1 },
    { field: 'page', value: '10000', expected: 10_000 },
    { field: 'pageSize', value: '1', expected: 1 },
    { field: 'pageSize', value: '100', expected: 100 },
  ] as const)(
    'accepts $field boundary $value',
    ({ field, value, expected }) => {
      expect(listOutboxEventsSchema.parse({ [field]: value })[field]).toBe(
        expected,
      );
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
    expect(listOutboxEventsSchema.safeParse({ [field]: value })).toMatchObject({
      success: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({ path: [field] }),
        ]),
      },
    });
  });

  it.each(Object.values(OutboxStatus))('accepts status %s', (status) => {
    expect(listOutboxEventsSchema.parse({ status })).toEqual({
      page: 1,
      pageSize: 20,
      status,
    });
  });

  it.each(['', 'failed', 'FAILED ', 'UNKNOWN', null, ['FAILED', 'PENDING']])(
    'rejects invalid status %j instead of using the default',
    (status) => {
      expect(listOutboxEventsSchema.safeParse({ status }).success).toBe(false);
    },
  );

  it.each(['role', 'staffId', 'storeId', 'leaseToken', 'unexpected'])(
    'rejects unknown query field %s',
    (field) => {
      expect(
        listOutboxEventsSchema.safeParse({ [field]: 'unexpected' }),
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
    },
  );

  it.each([null, undefined, [], 'page=1'])(
    'rejects non-object query %j',
    (input) => {
      expect(listOutboxEventsSchema.safeParse(input).success).toBe(false);
    },
  );
});
