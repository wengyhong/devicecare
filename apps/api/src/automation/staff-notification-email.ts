import type { ClaimSubmittedEvent } from './claim-submitted-event.schema.js';
import type { DecisionRecordedEvent } from './decision-recorded-event.schema.js';

export function buildStaffNotificationEmail(
  event: ClaimSubmittedEvent | DecisionRecordedEvent,
) {
  const submitted = event.type === 'claim.submitted';
  return {
    audience: submitted ? 'admin' : 'support',
    storeId: event.data.storeId,
    subject: submitted
      ? 'DeviceCare: new claim needs assessor assignment'
      : 'DeviceCare: claim decision recorded',
    text: [
      'DeviceCare local development notification. Fictional data only.',
      `Claim: ${event.data.claimId}`,
      `Store: ${event.data.storeId}`,
      `Event: ${event.eventId}`,
      `Recorded at: ${event.occurredAt}`,
      submitted
        ? 'A new claim needs an assessor. Open the claim to assign warehouse staff.'
        : `Recorded outcome: ${event.data.outcome}. Review the recorded decision and prepare a customer reply for human review. No customer message has been sent.`,
    ].join('\n\n'),
    claimPath: `/claims/${encodeURIComponent(event.data.claimId)}`,
  };
}
