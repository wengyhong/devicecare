import { describe, expect, it } from '@jest/globals';
import { reviewReplyDraftSchema } from '../src/ai/review-reply-draft.schema.js';

describe('Reply-draft review request', () => {
  it.each([1, 2, 100])(
    'accepts positive draft version %s',
    (expectedVersion) => {
      expect(reviewReplyDraftSchema.parse({ expectedVersion })).toEqual({
        expectedVersion,
      });
    },
  );

  it.each([undefined, null, 0, -1, 1.5, '1', true])(
    'rejects invalid draft version %j',
    (expectedVersion) => {
      expect(
        reviewReplyDraftSchema.safeParse({ expectedVersion }).success,
      ).toBe(false);
    },
  );

  it('requires the version of the saved draft being reviewed', () => {
    expect(reviewReplyDraftSchema.safeParse({}).success).toBe(false);
  });

  it.each([
    'reviewedById',
    'reviewedAt',
    'reviewStatus',
    'subject',
    'body',
    'references',
    'claimVersion',
    'role',
  ])('rejects additional field %s', (field) => {
    expect(
      reviewReplyDraftSchema.safeParse({
        expectedVersion: 1,
        [field]: 'unexpected',
      }).success,
    ).toBe(false);
  });
});
