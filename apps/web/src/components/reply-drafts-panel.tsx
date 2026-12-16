import { useState } from 'react';
import type { ReactNode } from 'react';
import type { ReplyDraft } from '@/ai/reply-draft';
import { useReplyDrafts } from '@/hooks/use-reply-drafts';
import { useCreateReplyDraft } from '@/hooks/use-create-reply-draft';
import { Button } from './ui/button';
import { ReplyDraftEditForm } from './reply-draft-edit-form';
import { ReplyDraftReviewControl } from './reply-draft-review-control';
import { replyDraftReferenceLabel } from '@/ai/reply-draft-reference-label';

type Props = { accessToken: string | null; claimId: string | null };

function reviewLabel(draft: ReplyDraft): string {
  if (draft.isOutdated) return 'Outdated — regenerate before review';
  if (draft.reviewStatus === 'REVIEWED') return 'Reviewed';
  return 'Pending review';
}

export function ReplyDraftsPanel({ accessToken, claimId }: Props) {
  return (
    <ReplyDraftsContent
      key={JSON.stringify([accessToken, claimId])}
      accessToken={accessToken}
      claimId={claimId}
    />
  );
}

function ReplyDraftsContent({ accessToken, claimId }: Props) {
  const [refreshKey, setRefreshKey] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedEdit, setSavedEdit] = useState(false);
  const [reviewRecorded, setReviewRecorded] = useState(false);
  const result = useReplyDrafts(accessToken, claimId, refreshKey);
  const generation = useCreateReplyDraft(accessToken, claimId, () => {
    setRefreshKey((current) => current + 1);
  });
  const generating = generation.state.status === 'pending';
  function refreshDrafts() {
    generation.reset();
    setEditingId(null);
    setSavedEdit(false);
    setReviewRecorded(false);
    setRefreshKey((current) => current + 1);
  }
  let content: ReactNode;

  switch (result.status) {
    case 'signed_out':
    case 'idle':
      return null;
    case 'checking':
      content = <p role="status">Loading reply drafts…</p>;
      break;
    case 'invalid':
      content = <p role="alert">The claim ID is invalid.</p>;
      break;
    case 'unauthenticated':
      content = (
        <p role="alert">
          Your session could not be verified. Please sign out and sign in again.
        </p>
      );
      break;
    case 'forbidden':
      content = (
        <p role="alert">
          You do not have permission to view reply drafts for this claim.
        </p>
      );
      break;
    case 'not_found':
      content = <p role="alert">No claim was found in your permitted scope.</p>;
      break;
    case 'error':
      content = <p role="alert">{result.message}</p>;
      break;
    case 'ready':
      content =
        result.data.length === 0 ? (
          <p role="status">No reply drafts saved.</p>
        ) : (
          <ol className="grid min-w-0 gap-4">
            {result.data.map((draft) => (
              <li key={draft.id}>
                <article
                  aria-label={draft.subject}
                  className="grid min-w-0 gap-3 rounded-lg border border-slate-200 p-4"
                >
                  <h4 className="break-words font-medium">{draft.subject}</h4>
                  <p>
                    {draft.mode === 'mock'
                      ? 'Mock reply draft'
                      : 'AI-generated reply draft'}{' '}
                    — review against the claim record. No customer message has
                    been sent by this feature.
                  </p>
                  <p className="font-medium">{reviewLabel(draft)}</p>
                  <p className="break-words whitespace-pre-wrap">
                    {draft.body}
                  </p>
                  <p className="text-sm text-slate-600">
                    Created{' '}
                    <time dateTime={draft.createdAt}>
                      {new Date(draft.createdAt).toLocaleString()}
                    </time>
                  </p>
                  {draft.reviewedAt && !draft.isOutdated && (
                    <p className="text-sm text-slate-600">
                      Reviewed{' '}
                      <time dateTime={draft.reviewedAt}>
                        {new Date(draft.reviewedAt).toLocaleString()}
                      </time>
                    </p>
                  )}
                  <details>
                    <summary className="cursor-pointer">
                      Sources for staff review
                    </summary>
                    <ul className="list-disc space-y-1 pl-5">
                      {draft.references.map((reference, index) => (
                        <li key={index} className="break-words">
                          {replyDraftReferenceLabel(reference)}
                        </li>
                      ))}
                    </ul>
                  </details>
                  {editingId === draft.id && accessToken ? (
                    <ReplyDraftEditForm
                      key={`${draft.id}:${draft.version}:${accessToken}`}
                      draft={draft}
                      accessToken={accessToken}
                      onSavingChange={setSaving}
                      onSaved={() => {
                        setEditingId(null);
                        setSavedEdit(true);
                        setReviewRecorded(false);
                        setRefreshKey((current) => current + 1);
                      }}
                      onCancel={() => setEditingId(null)}
                      onRefresh={refreshDrafts}
                    />
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={draft.isOutdated || generating || saving}
                      onClick={() => {
                        setSavedEdit(false);
                        setReviewRecorded(false);
                        setEditingId(draft.id);
                      }}
                    >
                      Edit draft
                    </Button>
                  )}
                  {accessToken &&
                    !draft.isOutdated &&
                    draft.reviewStatus === 'PENDING_REVIEW' &&
                    editingId !== draft.id && (
                      <ReplyDraftReviewControl
                        key={`review:${draft.id}:${draft.version}:${accessToken}`}
                        draft={draft}
                        accessToken={accessToken}
                        disabled={generating || saving || editingId !== null}
                        onSavingChange={setSaving}
                        onReviewed={() => {
                          setSavedEdit(false);
                          setReviewRecorded(true);
                          setRefreshKey((current) => current + 1);
                        }}
                        onRefresh={refreshDrafts}
                      />
                    )}
                </article>
              </li>
            ))}
          </ol>
        );
      break;
  }

  return (
    <section
      aria-label="Customer reply drafts"
      aria-busy={result.status === 'checking' || generating || saving}
      className="mt-6 grid min-w-0 gap-3"
    >
      <h3>Customer reply drafts</h3>
      <p className="text-sm text-slate-600">
        Latest 20 saved drafts, newest first. Staff review is required before
        use.
      </p>
      <Button
        type="button"
        disabled={
          result.status !== 'ready' ||
          generating ||
          saving ||
          editingId !== null ||
          generation.state.status === 'error'
        }
        onClick={() => {
          void generation.generate();
        }}
      >
        {generating ? 'Generating reply draft…' : 'Generate reply draft'}
      </Button>
      {generating && (
        <p role="status">Generating a reply draft for staff review…</p>
      )}
      {generation.state.status === 'created' && (
        <p role="status">Reply draft saved. Review it before use.</p>
      )}
      {generation.state.status === 'error' && (
        <p role="alert">{generation.state.message}</p>
      )}
      {savedEdit && (
        <p role="status">Changes saved. This draft requires review.</p>
      )}
      {reviewRecorded && (
        <p role="status">Reply marked as reviewed. No message was sent.</p>
      )}
      <Button
        type="button"
        variant="outline"
        disabled={result.status === 'checking' || generating || saving}
        onClick={refreshDrafts}
      >
        Refresh drafts
      </Button>
      {content}
    </section>
  );
}
