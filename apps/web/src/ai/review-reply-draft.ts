import { apiConfiguration } from '@/config';
import { replyDraftSchema, reviewReplyDraftSchema } from './reply-draft';
import type { ReplyDraft, ReviewReplyDraftInput } from './reply-draft';

export type ReviewReplyDraftResult =
  | { status: 'reviewed'; data: Omit<ReplyDraft, 'isOutdated'> }
  | { status: 'invalid' }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' }
  | { status: 'not_found' }
  | { status: 'conflict' };

const reviewedReplyDraftSchema = replyDraftSchema
  .omit({ isOutdated: true })
  .extend({
    reviewStatus: replyDraftSchema.shape.reviewStatus.extract(['REVIEWED']),
    reviewedById: replyDraftSchema.shape.reviewedById.unwrap(),
    reviewedAt: replyDraftSchema.shape.reviewedAt.unwrap(),
  });

export async function reviewReplyDraft(
  claimId: string,
  draftId: string,
  input: ReviewReplyDraftInput,
  accessToken: string,
  signal?: AbortSignal,
): Promise<ReviewReplyDraftResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);
  const validated = reviewReplyDraftSchema.parse(input);
  const response = await fetch(
    `${apiConfiguration.url}/api/claims/${encodeURIComponent(claimId)}/reply-drafts/${encodeURIComponent(draftId)}/review`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(validated),
      signal,
    },
  );

  switch (response.status) {
    case 400:
      return { status: 'invalid' };
    case 401:
      return { status: 'unauthenticated' };
    case 403:
      return { status: 'forbidden' };
    case 404:
      return { status: 'not_found' };
    case 409:
      return { status: 'conflict' };
    case 200: {
      const body: unknown = await response.json();
      return { status: 'reviewed', data: reviewedReplyDraftSchema.parse(body) };
    }
    default:
      throw new Error('Unable to record reply review. Please try again.');
  }
}
