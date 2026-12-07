import { apiConfiguration } from '@/config';
import { completedAssessmentSchema } from './completed-assessment';
import type { CompletedAssessment } from './completed-assessment';

export type CompleteAssessmentInput = {
  expectedVersion: number;
  findings: string;
};

export type CompleteAssessmentResult =
  | { status: 'completed'; claim: CompletedAssessment }
  | { status: 'invalid' }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' }
  | { status: 'not_found' }
  | { status: 'conflict' };

export async function completeAssessment(
  claimId: string,
  input: CompleteAssessmentInput,
  accessToken: string,
): Promise<CompleteAssessmentResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);

  const response = await fetch(
    `${apiConfiguration.url}/api/claims/${encodeURIComponent(claimId)}/assessment/complete`,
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
      return {
        status: 'completed',
        claim: completedAssessmentSchema.parse(body),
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
        'Unable to confirm assessment completion. Refresh the claim before trying again.',
      );
  }
}
