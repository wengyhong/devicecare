import { apiConfiguration } from '@/config';
import { assignableAssessorsSchema } from './assignable-assessors';
import type { AssignableAssessor } from './assignable-assessors';

export type GetAssignableAssessorsResult =
  | { status: 'ready'; data: AssignableAssessor[] }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' };

export async function getAssignableAssessors(
  accessToken: string,
  signal?: AbortSignal,
): Promise<GetAssignableAssessorsResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);

  const response = await fetch(
    `${apiConfiguration.url}/api/claims/assignable-assessors`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      signal,
    },
  );

  switch (response.status) {
    case 200: {
      const body: unknown = await response.json();
      return { status: 'ready', data: assignableAssessorsSchema.parse(body) };
    }
    case 401:
      return { status: 'unauthenticated' };
    case 403:
      return { status: 'forbidden' };
    default:
      throw new Error('Unable to load assessors. Please try again.');
  }
}
