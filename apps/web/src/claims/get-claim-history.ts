import { apiConfiguration } from '@/config';
import { claimHistorySchema } from './claim-history';
import type { ClaimHistoryEntry } from './claim-history';

export type GetClaimHistoryResult =
  | { status: 'ready'; data: ClaimHistoryEntry[] }
  | { status: 'invalid' }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' }
  | { status: 'not_found' };

export async function getClaimHistory(
  claimId: string,
  accessToken: string,
  signal?: AbortSignal,
): Promise<GetClaimHistoryResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);
  const response = await fetch(
    `${apiConfiguration.url}/api/claims/${encodeURIComponent(claimId)}/history`,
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
      return { status: 'ready', data: claimHistorySchema.parse(body) };
    }
    default:
      throw new Error('Unable to load claim history. Please try again.');
  }
}
