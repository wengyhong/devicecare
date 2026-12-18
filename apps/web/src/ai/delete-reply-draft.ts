import { apiConfiguration } from '@/config';

export async function deleteReplyDraft(
  claimId: string,
  draftId: string,
  expectedVersion: number,
  accessToken: string,
  signal: AbortSignal,
) {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);
  const response = await fetch(
    `${apiConfiguration.url}/api/claims/${encodeURIComponent(claimId)}/reply-drafts/${encodeURIComponent(draftId)}`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ expectedVersion }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    },
  );
  switch (response.status) {
    case 204:
      return 'deleted' as const;
    case 400:
      return 'invalid' as const;
    case 401:
      return 'unauthenticated' as const;
    case 403:
      return 'forbidden' as const;
    case 404:
      return 'not_found' as const;
    case 409:
      return 'conflict' as const;
    default:
      throw new Error(
        'Unable to confirm draft deletion. Refresh drafts or retry deleting this draft.',
      );
  }
}
