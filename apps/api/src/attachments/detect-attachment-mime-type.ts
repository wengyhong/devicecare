import { fileTypeFromBuffer } from 'file-type';

import type { FileTypeResult } from 'file-type';
import type { AttachmentMimeType } from './attachment-policy.js';

import { isAttachmentMimeType } from './attachment-policy.js';

import { validateAttachmentSize } from './validate-attachment-size.js';
import {
  BadRequestException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';

export async function detectAttachmentMimeType(
  buffer: Uint8Array,
): Promise<AttachmentMimeType> {
  validateAttachmentSize(buffer.byteLength);

  let detected: FileTypeResult | undefined;

  try {
    detected = await fileTypeFromBuffer(buffer);
  } catch {
    throw new BadRequestException('Unable to read photo file');
  }

  if (detected === undefined || !isAttachmentMimeType(detected.mime)) {
    throw new UnsupportedMediaTypeException(
      'Only JPEG, PNG, and WebP photos are supported',
    );
  }

  return detected.mime;
}
