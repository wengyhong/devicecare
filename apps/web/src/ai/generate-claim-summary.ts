import { apiConfiguration } from '@/config';
import { claimSummaryResponseSchema } from './claim-summary';
import type { ClaimSummaryResponse } from './claim-summary';

export type GenerateClaimSummaryResult =
  | { status: 'ready'; data: ClaimSummaryResponse }
  | { status: 'invalid' }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' }
  | { status: 'not_found' };

export async function generateClaimSummary(
  claimId: string,
  accessToken: string,
  signal?: AbortSignal,
): Promise<GenerateClaimSummaryResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);

  const response = await fetch(
    `${apiConfiguration.url}/api/claims/${encodeURIComponent(claimId)}/summary`,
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
    case 200: {
      const body: unknown = await response.json();
      return { status: 'ready', data: claimSummaryResponseSchema.parse(body) };
    }
    default:
      throw new Error(
        'Unable to generate the claim summary. Please try again.',
      );
  }
}
