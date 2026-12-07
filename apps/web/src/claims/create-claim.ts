import { apiConfiguration } from '@/config';
import { createdClaimSchema } from './created-claim';
import type { CreatedClaim } from './created-claim';

export type CreateClaimInput = {
  purchaseRecordId: string;
  type: 'RETURN' | 'WARRANTY';
  description: string;
};

export type CreateClaimResult =
  | { status: 'created'; claim: CreatedClaim }
  | { status: 'invalid' }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' }
  | { status: 'purchase_not_found' }
  | { status: 'ineligible' };

export async function createClaim(
  input: CreateClaimInput,
  accessToken: string,
): Promise<CreateClaimResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);

  const response = await fetch(`${apiConfiguration.url}/api/claims`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(input),
  });

  switch (response.status) {
    case 400:
      return { status: 'invalid' };
    case 401:
      return { status: 'unauthenticated' };
    case 403:
      return { status: 'forbidden' };
    case 404:
      return { status: 'purchase_not_found' };
    case 422:
      return { status: 'ineligible' };
    case 201: {
      const body: unknown = await response.json();
      return { status: 'created', claim: createdClaimSchema.parse(body) };
    }
    default:
      throw new Error(
        'Unable to confirm claim submission. Check whether it was saved before trying again.',
      );
  }
}
