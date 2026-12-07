import { apiConfiguration } from '@/config';
import { assignedClaimSchema } from './assigned-claim';
import type { AssignedClaim } from './assigned-claim';

export type AssignAssessorInput = {
  assessorId: string;
  expectedVersion: number;
};

export type AssignAssessorResult =
  | { status: 'assigned'; claim: AssignedClaim }
  | { status: 'invalid' }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' }
  | { status: 'not_found' }
  | { status: 'conflict' };

export async function assignAssessor(
  claimId: string,
  input: AssignAssessorInput,
  accessToken: string,
): Promise<AssignAssessorResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);

  const response = await fetch(
    `${apiConfiguration.url}/api/claims/${encodeURIComponent(claimId)}/assessor`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input),
    },
  );

  switch (response.status) {
    case 200: {
      const body: unknown = await response.json();
      return { status: 'assigned', claim: assignedClaimSchema.parse(body) };
    }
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
    default:
      throw new Error(
        'Unable to confirm assessor assignment. Refresh the claim before trying again.',
      );
  }
}
