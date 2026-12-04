import { UnprocessableEntityException } from '@nestjs/common';
import { ClaimType } from '../generated/prisma/enums.js';
import { evaluateReturnEligibility } from '../policy/return-eligibility.js';
import { evaluateWarrantyEligibility } from '../policy/warranty-eligibility.js';

export function assertClaimEligible(
  type: ClaimType,
  purchasedOn: string,
  evaluationDate: string,
  warrantyMonths: number,
  returnWindowDays: number,
): void {
  let eligible = false;
  switch (type) {
    case ClaimType.RETURN:
      eligible = evaluateReturnEligibility(
        purchasedOn,
        evaluationDate,
        returnWindowDays,
      ).eligible;
      break;

    case ClaimType.WARRANTY:
      eligible = evaluateWarrantyEligibility(
        purchasedOn,
        evaluationDate,
        warrantyMonths,
      ).eligible;
      break;
  }

  if (!eligible) {
    throw new UnprocessableEntityException(
      'The purchase is outside the eligible period for this claim type',
    );
  }
}
