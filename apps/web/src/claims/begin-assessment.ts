import { apiConfiguration } from '@/config';
import { startedAssessmentSchema } from './started-assessment';
import type { StartedAssessment } from './started-assessment';

export type BeginAssessmentInput = { expectedVersion: number };
export type BeginAssessmentResult =
  | { status: 'started'; claim: StartedAssessment }
  | { status: 'invalid' }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' }
  | { status: 'not_found' }
  | { status: 'conflict' };

export async function beginAssessment(
  claimId: string,
  input: BeginAssessmentInput,
  accessToken: string,
): Promise<BeginAssessmentResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);
  const response = await fetch(
    `${apiConfiguration.url}/api/claims/${encodeURIComponent(claimId)}/assessment/start`,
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
      return { status: 'started', claim: startedAssessmentSchema.parse(body) };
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
        'Unable to confirm assessment start. Refresh the claim before trying again.',
      );
  }
}
