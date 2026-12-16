import { useEffect, useRef, useState } from 'react';
import { updateReplyDraft } from '@/ai/update-reply-draft';
import type { ReplyDraft, UpdateReplyDraftInput } from '@/ai/reply-draft';

const failureMessages = {
  invalid:
    'The edited reply or its sources are invalid. Check the content and refresh drafts before trying again.',
  unauthenticated:
    'Your session could not be verified. Please sign out and sign in again.',
  forbidden: 'You do not have permission to edit this reply draft.',
  not_found:
    'The claim or draft could not be found in your permitted scope. Refresh drafts.',
  conflict:
    'The claim or draft changed. Refresh drafts before editing again. Outdated drafts must be regenerated.',
};

export function useUpdateReplyDraft(
  draft: ReplyDraft,
  accessToken: string,
  onSaved: () => void,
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

  async function save(input: UpdateReplyDraftInput) {
    if (activeRequest.current || requiresRefresh || draft.isOutdated) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setPending(true);
    setErrorMessage(null);
    onSavingChange(true);
    let confirmed = false;

    try {
      const result = await updateReplyDraft(
        draft.claimId,
        draft.id,
        input,
        accessToken,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (result.status === 'updated') {
        confirmed = true;
      } else {
        setErrorMessage(failureMessages[result.status]);
        setRequiresRefresh(true);
      }
    } catch {
      if (!controller.signal.aborted) {
        setErrorMessage(
          'Unable to confirm the reply draft was saved. Refresh drafts before trying again.',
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

    if (confirmed && !controller.signal.aborted) onSaved();
  }

  return { pending, errorMessage, requiresRefresh, save };
}
