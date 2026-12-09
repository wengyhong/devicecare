import { describe, expect, it } from '@jest/globals';
import { getOverdueAssessmentFilter } from '../src/dashboard/overdue-assessment-filter.js';

describe('Assessment SLA cutoff calculation', () => {
  it.each([
    {
      name: 'default target',
      reference: '2026-12-09T12:00:00.123Z',
      hours: 48,
      cutoff: '2026-12-07T12:00:00.123Z',
    },
    {
      name: 'equivalent offset instant',
      reference: '2026-12-09T20:00:00.123+08:00',
      hours: 48,
      cutoff: '2026-12-07T12:00:00.123Z',
    },
    {
      name: 'leap day',
      reference: '2028-03-01T00:00:00Z',
      hours: 48,
      cutoff: '2028-02-28T00:00:00Z',
    },
    {
      name: 'daylight-saving offset',
      reference: '2026-03-09T01:00:00-04:00',
      hours: 48,
      cutoff: '2026-03-07T05:00:00Z',
    },
    {
      name: 'year boundary',
      reference: '2027-01-01T01:00:00Z',
      hours: 48,
      cutoff: '2026-12-30T01:00:00Z',
    },
    {
      name: 'maximum configured hours',
      reference: '2027-01-01T00:00:00Z',
      hours: 8760,
      cutoff: '2026-01-01T00:00:00Z',
    },
  ])(
    'uses elapsed UTC hours across $name without mutating the reference',
    ({ reference, hours, cutoff }) => {
      const now = new Date(reference);
      const before = now.getTime();
      const filter = getOverdueAssessmentFilter(now, hours);
      expect(filter.createdAt).toEqual({ lt: new Date(cutoff) });
      expect(now.getTime()).toBe(before);
    },
  );
});
