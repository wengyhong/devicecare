export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

export const ALLOWED_ATTACHMENT_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type AttachmentMimeType = (typeof ALLOWED_ATTACHMENT_MIME_TYPES)[number];

export const ATTACHMENT_URL_TTL_SECONDS = 60;

export function isAttachmentMimeType(
  value: unknown,
): value is AttachmentMimeType {
  return ALLOWED_ATTACHMENT_MIME_TYPES.some(
    (allowedType) => allowedType === value,
  );
}

export const DEFAULT_ATTACHMENT_BUCKET = 'devicecare-claim-photos';

export const STORAGE_REQUEST_TIMEOUT_MS = 30_000;
export const ATTACHMENT_CLEANUP_GRACE_MS = 60 * 60 * 1000;
export const ATTACHMENT_CLEANUP_BATCH_SIZE = 20;
