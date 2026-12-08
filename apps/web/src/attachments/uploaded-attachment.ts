import { z } from 'zod';
import { claimAttachmentSchema } from './claim-attachment';

export const uploadedAttachmentSchema = claimAttachmentSchema.extend({
  claimId: z.uuid(),
});

export type UploadedAttachment = z.infer<typeof uploadedAttachmentSchema>;
