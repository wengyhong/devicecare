import { apiConfiguration } from '@/config';
import { photoAccessUrlSchema } from './photo-access-url';
import type { PhotoAccessUrl } from './photo-access-url';

export type GetPhotoAccessUrlResult =
  | { status: 'ready'; data: PhotoAccessUrl }
  | { status: 'invalid' }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' }
  | { status: 'not_found' };

export async function getPhotoAccessUrl(
  claimId: string,
  attachmentId: string,
  accessToken: string,
  signal?: AbortSignal,
): Promise<GetPhotoAccessUrlResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);

  const response = await fetch(
    `${apiConfiguration.url}/api/claims/${encodeURIComponent(claimId)}/attachments/${encodeURIComponent(attachmentId)}/access-url`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store',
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
      return { status: 'ready', data: photoAccessUrlSchema.parse(body) };
    }
    default:
      throw new Error('Unable to load photo. Please try again.');
  }
}
