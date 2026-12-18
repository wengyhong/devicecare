import { useEffect, useRef, useState } from 'react';
import { createReplyDraft } from '@/ai/create-reply-draft';
import { generateReplyDraft } from '@/ai/generate-reply-draft';
import type { ReplyDraftPreview } from '@/ai/reply-draft';

type GenerationState =
  | { status: 'idle' }
  | { status: 'pending' }
  | { status: 'preview'; data: ReplyDraftPreview }
  | { status: 'saving'; data: ReplyDraftPreview }
  | { status: 'error'; message: string; preview?: ReplyDraftPreview };

const failureMessages = {
  invalid: 'The reply preview is invalid. Generate a new draft.',
  unauthenticated:
    'Your session could not be verified. Please sign out and sign in again.',
  forbidden:
    'You do not have permission to prepare reply drafts for this claim.',
  not_found: 'No claim or preview was found in your permitted scope.',
  conflict: 'The claim changed. Generate a new reply draft before saving.',
};

export function useCreateReplyDraft(
  accessToken: string | null,
  claimId: string | null,
  onSaved: () => void,
) {
  const key = JSON.stringify([accessToken, claimId]);
  const [snapshot, setSnapshot] = useState<{
    key: string;
    state: GenerationState;
  } | null>(null);
  const activeRequest = useRef<AbortController | null>(null);
  const state: GenerationState =
    snapshot?.key === key ? snapshot.state : { status: 'idle' };
  const preview =
    state.status === 'preview' || state.status === 'saving'
      ? state.data
      : state.status === 'error'
        ? state.preview
        : undefined;

  useEffect(
    () => () => {
      activeRequest.current?.abort();
      activeRequest.current = null;
    },
    [key],
  );

  async function generate() {
    if (!accessToken || !claimId || activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setSnapshot({ key, state: { status: 'pending' } });
    try {
      const result = await generateReplyDraft(
        claimId,
        accessToken,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setSnapshot({
        key,
        state:
          result.status === 'preview'
            ? { status: 'preview', data: result.data }
            : { status: 'error', message: failureMessages[result.status] },
      });
    } catch {
      if (!controller.signal.aborted)
        setSnapshot({
          key,
          state: {
            status: 'error',
            message: 'Unable to generate a reply draft. Please try again.',
          },
        });
    } finally {
      if (activeRequest.current === controller) activeRequest.current = null;
    }
  }

  async function save() {
    if (!accessToken || !claimId || !preview || activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setSnapshot({ key, state: { status: 'saving', data: preview } });
    let saved = false;
    try {
      const result = await createReplyDraft(
        claimId,
        accessToken,
        preview.previewToken,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (result.status === 'created') {
        saved = true;
        setSnapshot({ key, state: { status: 'idle' } });
      } else {
        setSnapshot({
          key,
          state: {
            status: 'error',
            message: failureMessages[result.status],
            preview,
          },
        });
      }
    } catch {
      if (!controller.signal.aborted)
        setSnapshot({
          key,
          state: {
            status: 'error',
            message:
              'Unable to confirm the draft was saved. Retry Save draft or refresh saved drafts.',
            preview,
          },
        });
    } finally {
      if (activeRequest.current === controller) activeRequest.current = null;
    }
    if (saved && !controller.signal.aborted) onSaved();
  }

  function reset() {
    if (!activeRequest.current) setSnapshot(null);
  }

  return { state, preview, generate, save, reset };
}
