// Excerpt of docs/sample-policy.md for reply generation. Update the version when
// these supplied policy statements change.
export const REPLY_DRAFT_POLICY = {
  version: 'devicecare-sample-v1',
  fictional: true,
  sections: [
    {
      id: 'return-eligibility',
      text: 'Return eligibility uses the server-configured return window and is separate from warranty eligibility.',
    },
    {
      id: 'warranty-eligibility',
      text: 'Warranty eligibility uses the purchase record’s warranty duration. Expiration of the return window does not imply expiration of the warranty.',
    },
    {
      id: 'independent-checks-and-human-decisions',
      text: 'Eligibility permits assessment but does not guarantee approval, repair, or replacement. Authorised people record decisions. AI does not decide eligibility or claim outcomes.',
    },
  ],
} as const;
