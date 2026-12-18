import { apiConfiguration } from '@/config';
import { replyDraftListSchema } from './reply-draft';
import type { ReplyDraft } from './reply-draft';

export type GetReplyDraftsResult =
  | { status: 'ready'; data: ReplyDraft[] }
  | { status: 'invalid' }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' }
  | { status: 'not_found' };

export async function getReplyDrafts(
  claimId: string,
  accessToken: string,
  signal?: AbortSignal,
): Promise<GetReplyDraftsResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);

  const response = await fetch(
    `${apiConfiguration.url}/api/claims/${encodeURIComponent(claimId)}/reply-drafts`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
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
    case 200: {
      const body: unknown = await response.json();
      return { status: 'ready', data: replyDraftListSchema.parse(body) };
    }
    default:
      throw new Error('Unable to load reply drafts. Please try again.');
  }
}
