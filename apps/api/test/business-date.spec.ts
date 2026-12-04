import { describe, expect, it } from '@jest/globals';
import { execFileSync } from 'node:child_process';
import {
  addCalendarDays,
  addCalendarMonths,
  getBusinessDate,
} from '../src/policy/business-date.js';

describe('Business calendar date in Asia/Kuala_Lumpur', () => {
  it.each([
    { instant: '2026-12-02T00:00:00.000Z', expected: '2026-12-02' },
    { instant: '2026-12-02T15:59:59.999Z', expected: '2026-12-02' },
    { instant: '2026-12-02T16:00:00.000Z', expected: '2026-12-03' },
    { instant: '2026-12-02T16:00:00.001Z', expected: '2026-12-03' },
    { instant: '2026-01-31T15:59:59.999Z', expected: '2026-01-31' },
    { instant: '2026-01-31T16:00:00.000Z', expected: '2026-02-01' },
    { instant: '2026-12-31T15:59:59.999Z', expected: '2026-12-31' },
    { instant: '2026-12-31T16:00:00.000Z', expected: '2027-01-01' },
    { instant: '2024-02-28T16:00:00.000Z', expected: '2024-02-29' },
    { instant: '2024-02-29T16:00:00.000Z', expected: '2024-03-01' },
    { instant: '2025-02-28T16:00:00.000Z', expected: '2025-03-01' },
  ])('formats $instant as $expected', ({ instant, expected }) => {
    expect(getBusinessDate(new Date(instant))).toBe(expected);
  });

  it.each([
    '2026-12-02T16:00:00.000Z',
    '2026-12-03T00:00:00.000+08:00',
    '2026-12-02T08:00:00.000-08:00',
  ])('treats equivalent instants identically: %s', (instant) => {
    expect(getBusinessDate(new Date(instant))).toBe('2026-12-03');
  });

  it('does not mutate the supplied instant', () => {
    const instant = new Date('2026-12-31T16:00:00.000Z');
    const before = instant.getTime();
    expect(getBusinessDate(instant)).toBe('2027-01-01');
    expect(instant.getTime()).toBe(before);
  });

  it('rejects an invalid instant instead of returning an invalid business date', () => {
    expect(() => getBusinessDate(new Date(Number.NaN))).toThrow(RangeError);
  });
});

describe('Adding calendar months with month-end clamping', () => {
  it.each([
    { date: '2027-01-31', months: 0, expected: '2027-01-31' },
    { date: '2027-01-15', months: 1, expected: '2027-02-15' },
    { date: '2027-01-31', months: 1, expected: '2027-02-28' },
    { date: '2028-01-31', months: 1, expected: '2028-02-29' },
    { date: '2027-03-31', months: 1, expected: '2027-04-30' },
    { date: '2027-04-30', months: 1, expected: '2027-05-30' },
    { date: '2027-01-31', months: 2, expected: '2027-03-31' },
    { date: '2027-12-31', months: 2, expected: '2028-02-29' },
    { date: '2024-02-29', months: 12, expected: '2025-02-28' },
    { date: '2024-02-29', months: 48, expected: '2028-02-29' },
    { date: '2026-12-02', months: 12, expected: '2027-12-02' },
    { date: '2026-12-02', months: 25, expected: '2029-01-02' },
    { date: '1999-01-31', months: 13, expected: '2000-02-29' },
    { date: '2099-01-31', months: 13, expected: '2100-02-28' },
    { date: '0099-12-31', months: 2, expected: '0100-02-28' },
  ])(
    'adds $months months to $date to produce $expected',
    ({ date, months, expected }) => {
      expect(addCalendarMonths(date, months)).toBe(expected);
    },
  );

  it.each(['America/Los_Angeles', 'Asia/Kuala_Lumpur'])(
    'preserves calendar arithmetic when the server timezone is %s',
    (timezone) => {
      // A separate Node process gives Date a real host timezone, independently
      // of Jest's environment. No shell is involved in this invocation.
      const moduleUrl = new URL(
        '../src/policy/business-date.js',
        import.meta.url,
      ).href;
      const script = `
        const { addCalendarMonths, addCalendarDays } = await import(${JSON.stringify(moduleUrl)});
        process.stdout.write(JSON.stringify([
          addCalendarMonths('2027-01-31', 1),
          addCalendarMonths('2027-01-31', 2),
          addCalendarMonths('2024-02-29', 12),
          addCalendarDays('2026-12-31', 1),
        ]));
      `;
      const output = execFileSync(
        process.execPath,
        ['--input-type=module', '-e', script],
        { env: { ...process.env, TZ: timezone }, encoding: 'utf8' },
      );
      expect(JSON.parse(output)).toEqual([
        '2027-02-28',
        '2027-03-31',
        '2025-02-28',
        '2027-01-01',
      ]);
    },
  );
});

describe('Adding calendar days to a validated purchase date', () => {
  it.each([
    { date: '2026-12-01', days: 0, expected: '2026-12-01' },
    { date: '2026-12-01', days: 14, expected: '2026-12-15' },
    { date: '2026-01-31', days: 1, expected: '2026-02-01' },
    { date: '2026-04-30', days: 1, expected: '2026-05-01' },
    { date: '2026-12-31', days: 1, expected: '2027-01-01' },
    { date: '2026-12-20', days: 14, expected: '2027-01-03' },
    { date: '2024-02-28', days: 1, expected: '2024-02-29' },
    { date: '2024-02-29', days: 1, expected: '2024-03-01' },
    { date: '2025-02-28', days: 1, expected: '2025-03-01' },
    { date: '2000-02-28', days: 1, expected: '2000-02-29' },
    { date: '2100-02-28', days: 1, expected: '2100-03-01' },
    { date: '2024-01-01', days: 366, expected: '2025-01-01' },
    { date: '2025-01-01', days: 365, expected: '2026-01-01' },
  ])(
    'adds $days days to $date to produce $expected',
    ({ date, days, expected }) => {
      expect(addCalendarDays(date, days)).toBe(expected);
    },
  );
});
