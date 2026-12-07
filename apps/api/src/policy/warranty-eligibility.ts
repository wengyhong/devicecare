import { addCalendarMonths } from './business-date.js';

export function evaluateWarrantyEligibility(
  purchasedOn: string,
  evaluationDate: string,
  warrantyMonths: number,
): { eligible: boolean; lastEligibleDate: string } {
  const lastEligibleDate = addCalendarMonths(purchasedOn, warrantyMonths);

  const eligible =
    purchasedOn <= evaluationDate && evaluationDate <= lastEligibleDate;

  return { eligible, lastEligibleDate };
}
