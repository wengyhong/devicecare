import { apiConfiguration } from '@/config';
import { uploadedAttachmentSchema } from './uploaded-attachment';
import type { UploadedAttachment } from './uploaded-attachment';

export type UploadClaimPhotoResult =
  | { status: 'uploaded'; attachment: UploadedAttachment }
  | { status: 'invalid' }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' }
  | { status: 'not_found' }
  | { status: 'conflict' }
  | { status: 'too_large' }
  | { status: 'unsupported_type' };

export async function uploadClaimPhoto(
  claimId: string,
  file: File,
  accessToken: string,
  signal?: AbortSignal,
): Promise<UploadClaimPhotoResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);

  const formData = new FormData();
  formData.append('file', file);

  const response = await fetch(
    `${apiConfiguration.url}/api/claims/${encodeURIComponent(claimId)}/attachments`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
      signal,
      body: formData,
    },
  );

  switch (response.status) {
    case 201: {
      const body: unknown = await response.json();
      return {
        status: 'uploaded',
        attachment: uploadedAttachmentSchema.parse(body),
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
    case 413:
      return { status: 'too_large' };
    case 415:
      return { status: 'unsupported_type' };
    default:
      throw new Error(
        'Unable to confirm photo upload. Refresh the photo list before trying again.',
      );
  }
}
