import { apiConfiguration } from '@/config';
import { claimDetailsSchema } from './claim-details';
import type { ClaimDetails } from './claim-details';

export type GetClaimDetailsResult =
  | { status: 'ready'; data: ClaimDetails }
  | { status: 'invalid' }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' }
  | { status: 'not_found' };

export async function getClaimDetails(
  claimId: string,
  accessToken: string,
  signal?: AbortSignal,
): Promise<GetClaimDetailsResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);

  const response = await fetch(
    `${apiConfiguration.url}/api/claims/${encodeURIComponent(claimId)}`,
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
      return { status: 'ready', data: claimDetailsSchema.parse(body) };
    }
    default:
      throw new Error('Unable to load claim details. Please try again.');
  }
}
