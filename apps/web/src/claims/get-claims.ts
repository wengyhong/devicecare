import { apiConfiguration } from '@/config';
import { claimListSchema } from './claim-list';
import type { ClaimList, ClaimSummary } from './claim-list';

export type GetClaimsQuery = {
  page: number;
  pageSize: number;
  status?: ClaimSummary['status'];
};

export type GetClaimsResult =
  | { status: 'ready'; data: ClaimList }
  | { status: 'invalid' }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' };

export async function getClaims(
  query: GetClaimsQuery,
  accessToken: string,
  signal?: AbortSignal,
): Promise<GetClaimsResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);

  const parameters = new URLSearchParams({
    page: String(query.page),
    pageSize: String(query.pageSize),
  });
  if (query.status !== undefined) parameters.set('status', query.status);

  const response = await fetch(
    `${apiConfiguration.url}/api/claims?${parameters}`,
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
    case 200: {
      const body: unknown = await response.json();
      return { status: 'ready', data: claimListSchema.parse(body) };
    }
    default:
      throw new Error('Unable to load claims. Please try again.');
  }
}
