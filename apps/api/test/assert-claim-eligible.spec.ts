import { describe, expect, it } from '@jest/globals';
import { UnprocessableEntityException } from '@nestjs/common';
import { assertClaimEligible } from '../src/claims/assert-claim-eligible.js';
import { ClaimType } from '../src/generated/prisma/enums.js';

describe('Claim-type eligibility enforcement', () => {
  it.each([
    { type: ClaimType.RETURN, evaluationDate: '2026-12-01' },
    { type: ClaimType.RETURN, evaluationDate: '2026-12-15' },
    { type: ClaimType.WARRANTY, evaluationDate: '2026-12-01' },
    { type: ClaimType.WARRANTY, evaluationDate: '2027-12-01' },
  ])(
    'permits $type on inclusive boundary $evaluationDate',
    ({ type, evaluationDate }) => {
      expect(
        assertClaimEligible(type, '2026-12-01', evaluationDate, 12, 14),
      ).toBeUndefined();
    },
  );

  it.each([
    { type: ClaimType.RETURN, evaluationDate: '2026-11-30' },
    { type: ClaimType.RETURN, evaluationDate: '2026-12-16' },
    { type: ClaimType.WARRANTY, evaluationDate: '2026-11-30' },
    { type: ClaimType.WARRANTY, evaluationDate: '2027-12-02' },
  ])(
    'rejects $type outside its period on $evaluationDate with 422',
    ({ type, evaluationDate }) => {
      const evaluate = () =>
        assertClaimEligible(type, '2026-12-01', evaluationDate, 12, 14);
      expect(evaluate).toThrow(UnprocessableEntityException);
      try {
        evaluate();
      } catch (error) {
        expect(error).toMatchObject({
          status: 422,
          response: {
            statusCode: 422,
            error: 'Unprocessable Entity',
            message:
              'The purchase is outside the eligible period for this claim type',
          },
        });
      }
    },
  );

  it('permits warranty submission after return eligibility expires', () => {
    expect(() =>
      assertClaimEligible(ClaimType.RETURN, '2026-12-01', '2026-12-16', 12, 14),
    ).toThrow(UnprocessableEntityException);
    expect(
      assertClaimEligible(
        ClaimType.WARRANTY,
        '2026-12-01',
        '2026-12-16',
        12,
        14,
      ),
    ).toBeUndefined();
  });

  it('uses the configured return duration even when the recorded warranty has expired', () => {
    expect(() =>
      assertClaimEligible(
        ClaimType.WARRANTY,
        '2026-01-01',
        '2026-03-01',
        1,
        90,
      ),
    ).toThrow(UnprocessableEntityException);
    expect(
      assertClaimEligible(ClaimType.RETURN, '2026-01-01', '2026-03-01', 1, 90),
    ).toBeUndefined();
  });

  it('uses the recorded warranty duration rather than a fixed 12-month period', () => {
    expect(
      assertClaimEligible(
        ClaimType.WARRANTY,
        '2026-12-01',
        '2028-12-01',
        24,
        14,
      ),
    ).toBeUndefined();
    expect(() =>
      assertClaimEligible(
        ClaimType.WARRANTY,
        '2026-12-01',
        '2028-12-02',
        24,
        14,
      ),
    ).toThrow(UnprocessableEntityException);
  });

  it.each([
    { purchasedOn: '2024-02-29', evaluationDate: '2025-02-28', months: 12 },
    { purchasedOn: '2027-01-31', evaluationDate: '2027-02-28', months: 1 },
    { purchasedOn: '2028-01-31', evaluationDate: '2028-02-29', months: 1 },
    { purchasedOn: '2027-01-31', evaluationDate: '2027-03-31', months: 2 },
  ])(
    'permits the clamped warranty deadline $evaluationDate',
    ({ purchasedOn, evaluationDate, months }) => {
      expect(
        assertClaimEligible(
          ClaimType.WARRANTY,
          purchasedOn,
          evaluationDate,
          months,
          14,
        ),
      ).toBeUndefined();
    },
  );
});
