import { useEffect, useRef, useState } from 'react';
import { createReplyDraft } from '@/ai/create-reply-draft';

type GenerationState =
  | { status: 'idle' }
  | { status: 'pending' }
  | { status: 'created' }
  | { status: 'error'; message: string };

const failureMessages = {
  invalid: 'The claim ID is invalid. Refresh drafts before trying again.',
  unauthenticated:
    'Your session could not be verified. Please sign out and sign in again.',
  forbidden:
    'You do not have permission to generate reply drafts for this claim.',
  not_found: 'No claim was found in your permitted scope.',
  conflict:
    'The claim changed while generating the reply. Refresh drafts before trying again.',
};

export function useCreateReplyDraft(
  accessToken: string | null,
  claimId: string | null,
  onCreated: () => void,
) {
  const key = JSON.stringify([accessToken, claimId]);
  const [snapshot, setSnapshot] = useState<{
    key: string;
    state: GenerationState;
  } | null>(null);
  const activeRequest = useRef<{
    key: string;
    controller: AbortController;
  } | null>(null);
  const state: GenerationState =
    snapshot?.key === key ? snapshot.state : { status: 'idle' };

  useEffect(
    () => () => {
      activeRequest.current?.controller.abort();
      activeRequest.current = null;
    },
    [key],
  );

  async function generate() {
    if (
      !accessToken ||
      !claimId ||
      activeRequest.current ||
      state.status === 'error'
    )
      return;

    const controller = new AbortController();
    activeRequest.current = { key, controller };
    setSnapshot({ key, state: { status: 'pending' } });
    let confirmed = false;

    try {
      const result = await createReplyDraft(
        claimId,
        accessToken,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (result.status === 'created') {
        confirmed = true;
        setSnapshot({ key, state: { status: 'created' } });
      } else {
        setSnapshot({
          key,
          state: { status: 'error', message: failureMessages[result.status] },
        });
      }
    } catch {
      if (!controller.signal.aborted) {
        setSnapshot({
          key,
          state: {
            status: 'error',
            message:
              'Unable to confirm reply draft creation. Refresh drafts before trying again.',
          },
        });
      }
    } finally {
      if (activeRequest.current?.controller === controller)
        activeRequest.current = null;
    }

    if (confirmed && !controller.signal.aborted) onCreated();
  }

  function reset() {
    if (!activeRequest.current) setSnapshot(null);
  }

  return { state, generate, reset };
}
