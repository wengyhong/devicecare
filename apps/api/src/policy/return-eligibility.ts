import { addCalendarDays } from './business-date.js';

export function evaluateReturnEligibility(
  purchasedOn: string,
  evaluationDate: string,
  returnWindowDays: number,
): { eligible: boolean; lastEligibleDate: string } {
  const lastEligibleDate = addCalendarDays(purchasedOn, returnWindowDays);

  const eligible =
    purchasedOn <= evaluationDate && evaluationDate <= lastEligibleDate;

  return { eligible, lastEligibleDate };
}
