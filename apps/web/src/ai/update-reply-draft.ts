import { apiConfiguration } from '@/config';
import { replyDraftSchema, updateReplyDraftSchema } from './reply-draft';
import type { ReplyDraft, UpdateReplyDraftInput } from './reply-draft';

export type UpdateReplyDraftResult =
  | { status: 'updated'; data: Omit<ReplyDraft, 'isOutdated'> }
  | { status: 'invalid' }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' }
  | { status: 'not_found' }
  | { status: 'conflict' };

const updatedReplyDraftSchema = replyDraftSchema.omit({ isOutdated: true });

export async function updateReplyDraft(
  claimId: string,
  draftId: string,
  input: UpdateReplyDraftInput,
  accessToken: string,
  signal?: AbortSignal,
): Promise<UpdateReplyDraftResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);
  const validated = updateReplyDraftSchema.parse(input);
  const response = await fetch(
    `${apiConfiguration.url}/api/claims/${encodeURIComponent(claimId)}/reply-drafts/${encodeURIComponent(draftId)}`,
    {
      method: 'PATCH',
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
      return { status: 'updated', data: updatedReplyDraftSchema.parse(body) };
    }
    default:
      throw new Error('Unable to save reply draft. Please try again.');
  }
}
