import { apiConfiguration } from '@/config';
import { completedActionSchema } from './completed-action';
import type { CompletedAction } from './completed-action';

export type CompleteActionInput = {
  expectedVersion: number;
  completionDetails: string;
};

export type CompleteActionResult =
  | { status: 'completed'; claim: CompletedAction }
  | { status: 'invalid' }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' }
  | { status: 'not_found' }
  | { status: 'conflict' };

export async function completeAction(
  claimId: string,
  input: CompleteActionInput,
  accessToken: string,
  signal?: AbortSignal,
): Promise<CompleteActionResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);

  const response = await fetch(
    `${apiConfiguration.url}/api/claims/${encodeURIComponent(claimId)}/action/complete`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input),
      signal,
    },
  );

  switch (response.status) {
    case 200: {
      const body: unknown = await response.json();
      return {
        status: 'completed',
        claim: completedActionSchema.parse(body),
      };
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
        'Unable to confirm action completion. Refresh the claim before trying again.',
      );
  }
}
