import { describe, expect, it } from '@jest/globals';
import { lookupDeviceSchema } from '../src/devices/lookup-device.schema.js';

describe('Device lookup schema', () => {
  it.each(['demo-123', 'DEMO-123', ' \tDemo-123\r\n'])(
    'normalizes equivalent serial input %j',
    (serialNumber) => {
      expect(lookupDeviceSchema.parse({ serialNumber })).toEqual({
        serialNumber: 'DEMO-123',
      });
    },
  );

  it.each([1, 100])('accepts trimmed length boundary %s', (length) => {
    const serialNumber = 'a'.repeat(length);
    expect(
      lookupDeviceSchema.parse({ serialNumber: ` ${serialNumber} ` }),
    ).toEqual({ serialNumber: 'A'.repeat(length) });
  });

  it('preserves digits and hyphens', () => {
    expect(lookupDeviceSchema.parse({ serialNumber: 'ab-012-9z' })).toEqual({
      serialNumber: 'AB-012-9Z',
    });
  });

  it('requires serialNumber', () => {
    expect(lookupDeviceSchema.safeParse({})).toMatchObject({
      success: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({ path: ['serialNumber'] }),
        ]),
      },
    });
  });

  it.each([
    { label: 'undefined', value: undefined },
    { label: 'null', value: null },
    { label: 'number', value: 123 },
    { label: 'boolean', value: true },
    { label: 'array (including repeated query values)', value: ['DEMO-123'] },
    { label: 'object', value: { value: 'DEMO-123' } },
    { label: 'empty string', value: '' },
    { label: 'whitespace only', value: ' \t\r\n ' },
    { label: '101 characters', value: 'A'.repeat(101) },
    { label: 'internal space', value: 'DEMO 123' },
    { label: 'internal tab', value: 'DEMO\t123' },
    { label: 'internal newline', value: 'DEMO\n123' },
    { label: 'underscore', value: 'DEMO_123' },
    { label: 'slash', value: 'DEMO/123' },
    { label: 'period', value: 'DEMO.123' },
    { label: 'accented letter', value: 'DEMO-\u00e9' },
    { label: 'full-width letters', value: '\uff24\uff25\uff2d\uff2f-123' },
    { label: 'Unicode letter that uppercases to ASCII', value: 'DEMO-\u00df' },
  ])('rejects $label', ({ value }) => {
    expect(lookupDeviceSchema.safeParse({ serialNumber: value })).toMatchObject(
      {
        success: false,
        error: {
          issues: expect.arrayContaining([
            expect.objectContaining({ path: ['serialNumber'] }),
          ]),
        },
      },
    );
  });

  it.each(['storeId', 'role', 'authUserId', 'serialnumber'])(
    'rejects unexpected property %s',
    (field) => {
      expect(
        lookupDeviceSchema.safeParse({
          serialNumber: 'DEMO-123',
          [field]: 'unexpected',
        }),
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

  it.each([undefined, null, [], 'DEMO-123', 123, true])(
    'rejects non-object input %j',
    (input) => {
      expect(lookupDeviceSchema.safeParse(input).success).toBe(false);
    },
  );
});
