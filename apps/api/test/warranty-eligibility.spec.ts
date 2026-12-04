import { describe, expect, it } from '@jest/globals';
import { getBusinessDate } from '../src/policy/business-date.js';
import { evaluateReturnEligibility } from '../src/policy/return-eligibility.js';
import { evaluateWarrantyEligibility } from '../src/policy/warranty-eligibility.js';

describe('Fictional warranty eligibility', () => {
  it.each([
    { evaluationDate: '2024-02-28', eligible: false },
    { evaluationDate: '2024-02-29', eligible: true },
    { evaluationDate: '2024-12-01', eligible: true },
    { evaluationDate: '2025-02-28', eligible: true },
    { evaluationDate: '2025-03-01', eligible: false },
    { evaluationDate: '2026-02-28', eligible: false },
  ])(
    'evaluates $evaluationDate against inclusive leap-day anniversary boundaries',
    ({ evaluationDate, eligible }) => {
      expect(
        evaluateWarrantyEligibility('2024-02-29', evaluationDate, 12),
      ).toEqual({ eligible, lastEligibleDate: '2025-02-28' });
    },
  );

  it.each([
    {
      purchasedOn: '2027-01-31',
      months: 1,
      evaluationDate: '2027-02-28',
      eligible: true,
      deadline: '2027-02-28',
    },
    {
      purchasedOn: '2027-01-31',
      months: 1,
      evaluationDate: '2027-03-01',
      eligible: false,
      deadline: '2027-02-28',
    },
    {
      purchasedOn: '2028-01-31',
      months: 1,
      evaluationDate: '2028-02-29',
      eligible: true,
      deadline: '2028-02-29',
    },
    {
      purchasedOn: '2028-01-31',
      months: 1,
      evaluationDate: '2028-03-01',
      eligible: false,
      deadline: '2028-02-29',
    },
    {
      purchasedOn: '2027-01-31',
      months: 2,
      evaluationDate: '2027-03-31',
      eligible: true,
      deadline: '2027-03-31',
    },
    {
      purchasedOn: '2027-01-31',
      months: 2,
      evaluationDate: '2027-04-01',
      eligible: false,
      deadline: '2027-03-31',
    },
    {
      purchasedOn: '2027-12-31',
      months: 2,
      evaluationDate: '2028-02-29',
      eligible: true,
      deadline: '2028-02-29',
    },
    {
      purchasedOn: '2024-02-29',
      months: 48,
      evaluationDate: '2028-02-29',
      eligible: true,
      deadline: '2028-02-29',
    },
    {
      purchasedOn: '2026-12-02',
      months: 24,
      evaluationDate: '2028-12-02',
      eligible: true,
      deadline: '2028-12-02',
    },
    {
      purchasedOn: '2026-12-02',
      months: 24,
      evaluationDate: '2028-12-03',
      eligible: false,
      deadline: '2028-12-02',
    },
  ])(
    'uses $months calendar months from $purchasedOn on $evaluationDate',
    ({ purchasedOn, months, evaluationDate, eligible, deadline }) => {
      expect(
        evaluateWarrantyEligibility(purchasedOn, evaluationDate, months),
      ).toEqual({ eligible, lastEligibleDate: deadline });
    },
  );

  it('keeps warranty eligibility independent of an expired return window', () => {
    const purchasedOn = '2026-12-01';
    const evaluationDate = '2026-12-16';
    expect(evaluateReturnEligibility(purchasedOn, evaluationDate, 14)).toEqual({
      eligible: false,
      lastEligibleDate: '2026-12-15',
    });
    expect(
      evaluateWarrantyEligibility(purchasedOn, evaluationDate, 12),
    ).toEqual({
      eligible: true,
      lastEligibleDate: '2027-12-01',
    });
  });

  it.each([
    { instant: '2025-02-28T15:59:59.999Z', eligible: true },
    { instant: '2025-02-28T16:00:00.000Z', eligible: false },
  ])(
    'expires at Malaysian business midnight for $instant',
    ({ instant, eligible }) => {
      expect(
        evaluateWarrantyEligibility(
          '2024-02-29',
          getBusinessDate(new Date(instant)),
          12,
        ),
      ).toEqual({ eligible, lastEligibleDate: '2025-02-28' });
    },
  );
});
