import { z } from 'zod';
import { claimSubmittedEventSchema } from './claim-submitted-event.schema.js';

export const processSubmissionSchema = z.strictObject({
  eventId: claimSubmittedEventSchema.shape.eventId,
});

export type ProcessSubmissionInput = z.infer<typeof processSubmissionSchema>;
