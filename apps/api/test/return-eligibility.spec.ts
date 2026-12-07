import { describe, expect, it } from '@jest/globals';
import { getBusinessDate } from '../src/policy/business-date.js';
import { evaluateReturnEligibility } from '../src/policy/return-eligibility.js';

describe('Fictional return eligibility', () => {
  it.each([
    { evaluationDate: '2026-11-30', eligible: false },
    { evaluationDate: '2026-12-01', eligible: true },
    { evaluationDate: '2026-12-08', eligible: true },
    { evaluationDate: '2026-12-15', eligible: true },
    { evaluationDate: '2026-12-16', eligible: false },
    { evaluationDate: '2027-01-01', eligible: false },
  ])(
    'evaluates $evaluationDate with inclusive purchase and deadline boundaries',
    ({ evaluationDate, eligible }) => {
      expect(
        evaluateReturnEligibility('2026-12-01', evaluationDate, 14),
      ).toEqual({ eligible, lastEligibleDate: '2026-12-15' });
    },
  );

  it.each([
    {
      days: 1,
      evaluationDate: '2026-12-02',
      eligible: true,
      deadline: '2026-12-02',
    },
    {
      days: 1,
      evaluationDate: '2026-12-03',
      eligible: false,
      deadline: '2026-12-02',
    },
    {
      days: 30,
      evaluationDate: '2026-12-31',
      eligible: true,
      deadline: '2026-12-31',
    },
    {
      days: 30,
      evaluationDate: '2027-01-01',
      eligible: false,
      deadline: '2026-12-31',
    },
  ])(
    'uses a configured $days-day window on $evaluationDate',
    ({ days, evaluationDate, eligible, deadline }) => {
      expect(
        evaluateReturnEligibility('2026-12-01', evaluationDate, days),
      ).toEqual({ eligible, lastEligibleDate: deadline });
    },
  );

  it.each([
    {
      purchasedOn: '2026-01-31',
      evaluationDate: '2026-02-14',
      eligible: true,
      deadline: '2026-02-14',
    },
    {
      purchasedOn: '2026-01-31',
      evaluationDate: '2026-02-15',
      eligible: false,
      deadline: '2026-02-14',
    },
    {
      purchasedOn: '2026-12-20',
      evaluationDate: '2027-01-03',
      eligible: true,
      deadline: '2027-01-03',
    },
    {
      purchasedOn: '2026-12-20',
      evaluationDate: '2027-01-04',
      eligible: false,
      deadline: '2027-01-03',
    },
    {
      purchasedOn: '2024-02-20',
      evaluationDate: '2024-03-05',
      eligible: true,
      deadline: '2024-03-05',
    },
    {
      purchasedOn: '2024-02-20',
      evaluationDate: '2024-03-06',
      eligible: false,
      deadline: '2024-03-05',
    },
  ])(
    'handles calendar rollover from $purchasedOn on $evaluationDate',
    ({ purchasedOn, evaluationDate, eligible, deadline }) => {
      expect(
        evaluateReturnEligibility(purchasedOn, evaluationDate, 14),
      ).toEqual({ eligible, lastEligibleDate: deadline });
    },
  );

  it.each([
    { instant: '2026-12-15T15:59:59.999Z', eligible: true },
    { instant: '2026-12-15T16:00:00.000Z', eligible: false },
  ])(
    'uses Malaysian business midnight for expiry at $instant',
    ({ instant, eligible }) => {
      const evaluationDate = getBusinessDate(new Date(instant));
      expect(
        evaluateReturnEligibility('2026-12-01', evaluationDate, 14),
      ).toEqual({ eligible, lastEligibleDate: '2026-12-15' });
    },
  );
});
