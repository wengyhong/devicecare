import { apiConfiguration } from '@/config';
import { recordedDecisionSchema } from './recorded-decision';
import type { RecordedDecision } from './recorded-decision';

export type RecordDecisionInput =
  | { expectedVersion: number; outcome: 'REPAIR' | 'REPLACEMENT' }
  | { expectedVersion: number; outcome: 'REJECTION'; rejectionReason: string };

export type RecordDecisionResult =
  | { status: 'recorded'; claim: RecordedDecision }
  | { status: 'invalid' }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' }
  | { status: 'not_found' }
  | { status: 'conflict' };

export async function recordDecision(
  claimId: string,
  input: RecordDecisionInput,
  accessToken: string,
): Promise<RecordDecisionResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);

  const response = await fetch(
    `${apiConfiguration.url}/api/claims/${encodeURIComponent(claimId)}/decision`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input),
    },
  );

  switch (response.status) {
    case 201: {
      const body: unknown = await response.json();
      return { status: 'recorded', claim: recordedDecisionSchema.parse(body) };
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
        'Unable to confirm decision recording. Refresh the claim before trying again.',
      );
  }
}
