import { useEffect, useRef, useState } from 'react';
import { reviewReplyDraft } from '@/ai/review-reply-draft';
import type { ReplyDraft } from '@/ai/reply-draft';

const failureMessages = {
  invalid:
    'The review request is invalid. Refresh drafts before reviewing again.',
  unauthenticated:
    'Your session could not be verified. Please sign out and sign in again.',
  forbidden: 'You do not have permission to review this reply draft.',
  not_found:
    'The claim or draft could not be found in your permitted scope. Refresh drafts.',
  conflict:
    'The draft changed, was already reviewed, or is outdated. Refresh drafts and review the current content. Outdated drafts must be regenerated.',
};

export function useReviewReplyDraft(
  draft: ReplyDraft,
  accessToken: string,
  onReviewed: () => void,
  onSavingChange: (saving: boolean) => void,
) {
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requiresRefresh, setRequiresRefresh] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      activeRequest.current?.abort();
    },
    [],
  );

  async function review() {
    if (
      activeRequest.current ||
      requiresRefresh ||
      draft.isOutdated ||
      draft.reviewStatus !== 'PENDING_REVIEW'
    )
      return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setPending(true);
    setErrorMessage(null);
    onSavingChange(true);
    let confirmed = false;

    try {
      const result = await reviewReplyDraft(
        draft.claimId,
        draft.id,
        { expectedVersion: draft.version },
        accessToken,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (result.status === 'reviewed') {
        confirmed = true;
      } else {
        setErrorMessage(failureMessages[result.status]);
        setRequiresRefresh(true);
      }
    } catch {
      if (!controller.signal.aborted) {
        setErrorMessage(
          'Unable to confirm the review was recorded. Refresh drafts before trying again.',
        );
        setRequiresRefresh(true);
      }
    } finally {
      if (activeRequest.current === controller) activeRequest.current = null;
      if (!controller.signal.aborted) {
        setPending(false);
        onSavingChange(false);
      }
    }

    if (confirmed && !controller.signal.aborted) onReviewed();
  }

  return { pending, errorMessage, requiresRefresh, review };
}
