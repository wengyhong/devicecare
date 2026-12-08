import { z } from 'zod';

export const claimAttachmentSchema = z.object({
  id: z.uuid(),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  sizeBytes: z
    .number()
    .int()
    .positive()
    .max(5 * 1024 * 1024),
  createdAt: z.iso.datetime(),
});

export const claimAttachmentsSchema = z.array(claimAttachmentSchema);

export type ClaimAttachment = z.infer<typeof claimAttachmentSchema>;
