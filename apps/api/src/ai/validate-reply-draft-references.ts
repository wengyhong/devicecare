import { BadGatewayException } from '@nestjs/common';
import type { ReplyDraftContextService } from './reply-draft-context.service.js';
import { REPLY_DRAFT_POLICY } from './reply-draft-policy.js';
import type { ReplyDraftContent } from './reply-draft.schema.js';

type ReplyDraftContext = Awaited<
  ReturnType<ReplyDraftContextService['findContext']>
>;

export function validateReplyDraftReferences(
  content: ReplyDraftContent,
  context: ReplyDraftContext,
): void {
  for (const reference of content.references) {
    let available = false;

    switch (reference.source) {
      case 'claim':
        switch (reference.field) {
          case 'type':
          case 'status':
            available = true;
            break;
          case 'assessment.findings':
            available = Boolean(context.assessment?.findings.trim());
            break;
          case 'decision.outcome':
            available = context.decision !== null;
            break;
          case 'decision.rejectionReason':
            available = Boolean(context.decision?.rejectionReason?.trim());
            break;
        }
        break;
      case 'history':
        available = context.history.some(
          (entry) => entry.id === reference.historyId,
        );
        break;
      case 'policy':
        available = REPLY_DRAFT_POLICY.sections.some(
          (section) => section.id === reference.sectionId,
        );
        break;
    }

    if (!available) {
      throw new BadGatewayException(
        'Generated reply contains an unavailable reference',
      );
    }
  }
}
