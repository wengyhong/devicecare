import { spawnSync } from 'node:child_process';
import { describe, expect, it } from '@jest/globals';
import { toPurchaseDate } from '../src/devices/purchase-date.js';

describe('Purchase date transport conversion', () => {
  // Invalid input is rejected by registerDeviceSchema before this conversion.
  it.each([
    ['2026-12-02', '2026-12-02T00:00:00.000Z'],
    ['2024-02-29', '2024-02-29T00:00:00.000Z'],
    ['2000-02-29', '2000-02-29T00:00:00.000Z'],
    ['2026-01-31', '2026-01-31T00:00:00.000Z'],
    ['2026-12-31', '2026-12-31T00:00:00.000Z'],
    ['2027-01-01', '2027-01-01T00:00:00.000Z'],
    ['0099-01-01', '0099-01-01T00:00:00.000Z'],
    ['0001-01-01', '0001-01-01T00:00:00.000Z'],
    ['9999-12-31', '9999-12-31T00:00:00.000Z'],
  ])(
    'converts validated calendar date %s to UTC midnight',
    (date, expected) => {
      const converted = toPurchaseDate(date);

      expect(converted).toBeInstanceOf(Date);
      expect(converted.toISOString()).toBe(expected);
      expect([
        converted.getUTCHours(),
        converted.getUTCMinutes(),
        converted.getUTCSeconds(),
        converted.getUTCMilliseconds(),
      ]).toEqual([0, 0, 0, 0]);
    },
  );

  it.each([
    { timezone: 'Asia/Kuala_Lumpur', expectedOffset: -480 },
    { timezone: 'America/Los_Angeles', expectedOffset: 480 },
  ])(
    'preserves the transport date in a process running in $timezone',
    ({ timezone, expectedOffset }) => {
      const moduleUrl = new URL(
        '../src/devices/purchase-date.js',
        import.meta.url,
      ).href;
      const script = `
      import { toPurchaseDate } from ${JSON.stringify(moduleUrl)};
      const date = toPurchaseDate('2026-12-02');
      process.stdout.write(JSON.stringify({
        iso: date.toISOString(),
        offset: date.getTimezoneOffset(),
      }));
    `;
      const result = spawnSync(
        process.execPath,
        ['--input-type=module', '-e', script],
        {
          env: { ...process.env, TZ: timezone },
          encoding: 'utf8',
          timeout: 10000,
        },
      );

      expect(result.error).toBeUndefined();
      expect(result.status).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual({
        iso: '2026-12-02T00:00:00.000Z',
        offset: expectedOffset,
      });
    },
  );
});
