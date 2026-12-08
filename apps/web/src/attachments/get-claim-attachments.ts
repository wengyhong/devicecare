import { apiConfiguration } from '@/config';
import { claimAttachmentsSchema } from './claim-attachment';
import type { ClaimAttachment } from './claim-attachment';

export type GetClaimAttachmentsResult =
  | { status: 'ready'; data: ClaimAttachment[] }
  | { status: 'invalid' }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' }
  | { status: 'not_found' };

export async function getClaimAttachments(
  claimId: string,
  accessToken: string,
  signal?: AbortSignal,
): Promise<GetClaimAttachmentsResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);

  const response = await fetch(
    `${apiConfiguration.url}/api/claims/${encodeURIComponent(claimId)}/attachments`,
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
      return { status: 'ready', data: claimAttachmentsSchema.parse(body) };
    }
    default:
      throw new Error('Unable to load claim photos. Please try again.');
  }
}
