import { describe, expect, it } from '@jest/globals';
import { createAttachmentReference } from '../src/attachments/create-attachment-reference.js';
import type { AttachmentMimeType } from '../src/attachments/attachment-policy.js';

describe('Attachment storage reference generation', () => {
  const claimId = '11111111-1111-4111-8111-111111111111';

  it.each<{ mimeType: AttachmentMimeType; extension: string }>([
    { mimeType: 'image/jpeg', extension: 'jpg' },
    { mimeType: 'image/png', extension: 'png' },
    { mimeType: 'image/webp', extension: 'webp' },
  ])(
    'uses a UUID and the correct extension for $mimeType',
    ({ mimeType, extension }) => {
      const reference = createAttachmentReference(claimId, mimeType);
      expect(reference.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
      expect(reference.objectPath).toBe(
        `claims/${claimId}/${reference.id}.${extension}`,
      );
    },
  );

  it('generates distinct metadata IDs and paths for repeated photos on the same claim', () => {
    const first = createAttachmentReference(claimId, 'image/png');
    const second = createAttachmentReference(claimId, 'image/png');
    expect(second.id).not.toBe(first.id);
    expect(second.objectPath).not.toBe(first.objectPath);
  });
});
