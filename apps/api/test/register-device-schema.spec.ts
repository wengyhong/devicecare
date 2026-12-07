import { describe, expect, it } from '@jest/globals';
import { registerDeviceSchema } from '../src/devices/register-device.schema.js';

describe('Device registration schema', () => {
  const input = {
    storeId: '11111111-1111-4111-8111-111111111111',
    serialNumber: ' dc-123 ',
    brand: ' Fictional Devices ',
    modelName: ' Demo Phone ',
    purchasedOn: '2026-12-01',
    warrantyMonths: 12,
  };

  it('normalizes a valid request while preserving its purchase date', () => {
    expect(registerDeviceSchema.parse(input)).toEqual({
      storeId: input.storeId,
      serialNumber: 'DC-123',
      brand: 'Fictional Devices',
      modelName: 'Demo Phone',
      purchasedOn: '2026-12-01',
      warrantyMonths: 12,
    });
  });

  it.each(Object.keys(input))('requires the %s field', (field) => {
    const request = Object.fromEntries(
      Object.entries(input).filter(([key]) => key !== field),
    );
    expect(registerDeviceSchema.safeParse(request)).toMatchObject({
      success: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({ path: [field] }),
        ]),
      },
    });
  });

  it.each(Object.keys(input))('rejects null for %s', (field) => {
    expect(
      registerDeviceSchema.safeParse({ ...input, [field]: null }),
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
    { field: 'storeId', value: 123 },
    { field: 'serialNumber', value: 123 },
    { field: 'brand', value: 123 },
    { field: 'modelName', value: 123 },
    { field: 'purchasedOn', value: new Date('2026-12-01T00:00:00Z') },
    { field: 'warrantyMonths', value: '12' },
  ])('rejects the wrong data type for $field', ({ field, value }) => {
    expect(
      registerDeviceSchema.safeParse({ ...input, [field]: value }),
    ).toMatchObject({
      success: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({ path: [field] }),
        ]),
      },
    });
  });

  it.each(['serialNumber', 'brand', 'modelName'] as const)(
    'accepts the minimum and maximum trimmed length of %s',
    (field) => {
      for (const length of [1, 100]) {
        const value = 'A'.repeat(length);
        const parsed = registerDeviceSchema.parse({
          ...input,
          [field]: ` ${value} `,
        });
        expect(parsed[field]).toBe(value);
      }
    },
  );

  it.each([
    { field: 'serialNumber', value: '' },
    { field: 'serialNumber', value: ' \t ' },
    { field: 'serialNumber', value: 'A'.repeat(101) },
    { field: 'brand', value: '' },
    { field: 'brand', value: ' \t ' },
    { field: 'brand', value: 'A'.repeat(101) },
    { field: 'modelName', value: '' },
    { field: 'modelName', value: ' \t ' },
    { field: 'modelName', value: 'A'.repeat(101) },
    { field: 'storeId', value: 'not-a-uuid' },
    { field: 'storeId', value: ` ${input.storeId} ` },
  ])('rejects invalid $field=$value', ({ field, value }) => {
    expect(
      registerDeviceSchema.safeParse({ ...input, [field]: value }),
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
    'DC 123',
    'DC\t123',
    'DC_123',
    'DC/123',
    'DC.123',
    'DC-é',
    'ＤＣ-123',
    'DC-ß',
  ])(
    'rejects serial input outside the agreed ASCII alphabet: %s',
    (serialNumber) => {
      expect(
        registerDeviceSchema.safeParse({ ...input, serialNumber }),
      ).toMatchObject({
        success: false,
        error: {
          issues: expect.arrayContaining([
            expect.objectContaining({ path: ['serialNumber'] }),
          ]),
        },
      });
    },
  );

  it('normalizes equivalent serial inputs to the same value while preserving hyphens', () => {
    const values = ['dc-123', 'DC-123', ' Dc-123 '].map(
      (serialNumber) =>
        registerDeviceSchema.parse({ ...input, serialNumber }).serialNumber,
    );
    expect(values).toEqual(['DC-123', 'DC-123', 'DC-123']);
  });

  it.each(['2000-02-29', '2024-02-29', '2026-02-28', '2026-12-01'])(
    'preserves valid calendar date %s as a string',
    (purchasedOn) => {
      expect(
        registerDeviceSchema.parse({ ...input, purchasedOn }).purchasedOn,
      ).toBe(purchasedOn);
    },
  );

  it.each([
    '2026-02-29',
    '1900-02-29',
    '2026-02-30',
    '2026-04-31',
    '2026-13-01',
    '2026-00-01',
    '2026-01-00',
    '2026-1-1',
    '2026-12-01T00:00:00Z',
    ' 2026-12-01 ',
  ])('rejects invalid or non-date-only purchase value %s', (purchasedOn) => {
    expect(
      registerDeviceSchema.safeParse({ ...input, purchasedOn }),
    ).toMatchObject({
      success: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({ path: ['purchasedOn'] }),
        ]),
      },
    });
  });

  it.each([1, 2_147_483_647])(
    'accepts warranty integer boundary %s',
    (warrantyMonths) => {
      expect(
        registerDeviceSchema.parse({ ...input, warrantyMonths }).warrantyMonths,
      ).toBe(warrantyMonths);
    },
  );

  it.each([0, -1, 1.5, 2_147_483_648, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects invalid warranty months %s',
    (warrantyMonths) => {
      expect(
        registerDeviceSchema.safeParse({ ...input, warrantyMonths }),
      ).toMatchObject({
        success: false,
        error: {
          issues: expect.arrayContaining([
            expect.objectContaining({ path: ['warrantyMonths'] }),
          ]),
        },
      });
    },
  );

  it.each(['role', 'authUserId', 'id', 'seialNumber'])(
    'rejects unexpected property %s',
    (field) => {
      expect(
        registerDeviceSchema.safeParse({ ...input, [field]: 'unexpected' }),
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

  it.each([null, [], 'not-an-object'])(
    'rejects non-object request %j',
    (request) => {
      expect(registerDeviceSchema.safeParse(request).success).toBe(false);
    },
  );
});
