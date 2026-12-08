import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import { MAX_ATTACHMENT_BYTES } from './attachment-policy.js';

export function validateAttachmentSize(size: number): void {
  if (!Number.isInteger(size) || size < 1)
    throw new BadRequestException('Photo must contain at least one byte');

  if (size > MAX_ATTACHMENT_BYTES)
    throw new PayloadTooLargeException('Photo must not exceed 5 MiB');
}
