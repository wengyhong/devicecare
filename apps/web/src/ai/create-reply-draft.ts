import { apiConfiguration } from '@/config';
import { replyDraftSchema } from './reply-draft';
import type { ReplyDraft } from './reply-draft';

export type CreateReplyDraftResult =
  | { status: 'created'; data: Omit<ReplyDraft, 'isOutdated'> }
  | { status: 'invalid' }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' }
  | { status: 'not_found' }
  | { status: 'conflict' };

const createdReplyDraftSchema = replyDraftSchema.omit({ isOutdated: true });

export async function createReplyDraft(
  claimId: string,
  accessToken: string,
  previewToken: string,
  signal?: AbortSignal,
): Promise<CreateReplyDraftResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);

  const response = await fetch(
    `${apiConfiguration.url}/api/claims/${encodeURIComponent(claimId)}/reply-drafts`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ previewToken }),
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
    case 201: {
      const body: unknown = await response.json();
      return { status: 'created', data: createdReplyDraftSchema.parse(body) };
    }
    default:
      throw new Error('Unable to save the reply draft. Please try again.');
  }
}
