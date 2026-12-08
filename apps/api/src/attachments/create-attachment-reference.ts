import { randomUUID } from 'node:crypto';
import type { AttachmentMimeType } from './attachment-policy.js';

export function createAttachmentReference(
  claimId: string,
  mimeType: AttachmentMimeType,
): {
  id: string;
  objectPath: string;
} {
  const extensions: Record<AttachmentMimeType, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
  };

  const id = randomUUID();

  return {
    id,
    objectPath: `claims/${claimId}/${id}.${extensions[mimeType]}`,
  };
}
