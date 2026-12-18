import type { ReplyDraftContextService } from './reply-draft-context.service.js';
import type { ReplyDraftContent } from './reply-draft.schema.js';

export type ReplyDraftContext = Awaited<
  ReturnType<ReplyDraftContextService['findContext']>
>;

export interface ReplyDraftGenerator {
  generate(context: ReplyDraftContext): Promise<ReplyDraftContent>;
}

export const REPLY_DRAFT_GENERATOR = Symbol('REPLY_DRAFT_GENERATOR');
