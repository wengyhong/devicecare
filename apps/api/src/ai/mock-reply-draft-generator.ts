import { Injectable } from '@nestjs/common';
import type {
  ReplyDraftContext,
  ReplyDraftGenerator,
} from './reply-draft-generator.js';
import { replyDraftContentSchema } from './reply-draft.schema.js';
import type { ReplyDraftContent } from './reply-draft.schema.js';

const bodies: Record<ReplyDraftContext['status'], string> = {
  SUBMITTED: 'Your claim has been submitted and is awaiting assessment.',
  ASSESSMENT: 'Your claim is being assessed.',
  DECISION_PENDING:
    'The assessment is complete. Your claim is awaiting a decision.',
  ACTION_IN_PROGRESS:
    'Your claim is in progress following the recorded decision.',
  RESOLVED: 'Your claim has been resolved.',
};

@Injectable()
export class MockReplyDraftGenerator implements ReplyDraftGenerator {
  async generate(context: ReplyDraftContext): Promise<ReplyDraftContent> {
    return replyDraftContentSchema.parse({
      subject: 'Update on your DeviceCare claim',
      body: bodies[context.status],
      references: [{ source: 'claim', field: 'status' }],
    });
  }
}
