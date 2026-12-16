import { useState } from 'react';
import type { ReplyDraft } from '@/ai/reply-draft';
import { useReviewReplyDraft } from '@/hooks/use-review-reply-draft';
import { Button } from './ui/button';

type Props = {
  draft: ReplyDraft;
  accessToken: string;
  disabled: boolean;
  onReviewed: () => void;
  onRefresh: () => void;
  onSavingChange: (saving: boolean) => void;
};

export function ReplyDraftReviewControl({
  draft,
  accessToken,
  disabled,
  onReviewed,
  onRefresh,
  onSavingChange,
}: Props) {
  const [confirmed, setConfirmed] = useState(false);
  const review = useReviewReplyDraft(
    draft,
    accessToken,
    onReviewed,
    onSavingChange,
  );
  const unavailable =
    disabled ||
    review.pending ||
    review.requiresRefresh ||
    draft.isOutdated ||
    draft.reviewStatus !== 'PENDING_REVIEW';

  return (
    <div className="grid min-w-0 gap-3" aria-busy={review.pending}>
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={unavailable}
          onChange={(event) => setConfirmed(event.target.checked)}
        />
        <span>
          I checked this saved reply against the claim record and fictional
          policy.
        </span>
      </label>
      <Button
        type="button"
        disabled={unavailable || !confirmed}
        onClick={() => {
          if (confirmed) void review.review();
        }}
      >
        {review.pending ? 'Recording review…' : 'Mark as reviewed'}
      </Button>
      <p className="text-sm text-slate-600">
        Review records your approval of this saved wording. It does not send a
        message.
      </p>
      {review.errorMessage && <p role="alert">{review.errorMessage}</p>}
      {review.requiresRefresh && (
        <Button type="button" variant="outline" onClick={onRefresh}>
          Refresh before reviewing again
        </Button>
      )}
    </div>
  );
}
