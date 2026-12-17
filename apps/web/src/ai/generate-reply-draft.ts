import { apiConfiguration } from '@/config';
import { replyDraftPreviewSchema } from './reply-draft';
import type { ReplyDraftPreview } from './reply-draft';

export type GenerateReplyDraftResult =
  | { status: 'preview'; data: ReplyDraftPreview }
  | {
      status:
        'invalid' | 'unauthenticated' | 'forbidden' | 'not_found' | 'conflict';
    };

export async function generateReplyDraft(
  claimId: string,
  accessToken: string,
  signal?: AbortSignal,
): Promise<GenerateReplyDraftResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);
  const response = await fetch(
    `${apiConfiguration.url}/api/claims/${encodeURIComponent(claimId)}/reply-drafts/preview`,
    {
      method: 'POST',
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
    case 409:
      return { status: 'conflict' };
    case 200:
      return {
        status: 'preview',
        data: replyDraftPreviewSchema.parse(await response.json()),
      };
    default:
      throw new Error('Unable to generate a reply draft. Please try again.');
  }
}
