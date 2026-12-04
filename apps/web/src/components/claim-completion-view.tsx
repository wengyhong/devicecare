import type { ClaimDetails } from '@/claims/claim-details';

export function ClaimCompletionView({
  completion,
}: {
  completion: ClaimDetails['completion'];
}) {
  if (completion === null) return null;
  return (
    <section aria-label="Action completion" className="mt-6 grid gap-3">
      <h3>Action completion</h3>
      <dl className="grid gap-3">
        <div>
          <dt className="text-sm text-slate-600">Completion details</dt>
          <dd className="whitespace-pre-wrap break-words">
            {completion.completionDetails}
          </dd>
        </div>
        <div>
          <dt className="text-sm text-slate-600">Completed by</dt>
          <dd>{completion.completedBy.displayName}</dd>
        </div>
        <div>
          <dt className="text-sm text-slate-600">Completed</dt>
          <dd>
            <time dateTime={completion.completedAt}>
              {new Date(completion.completedAt).toLocaleString()}
            </time>
          </dd>
        </div>
      </dl>
    </section>
  );
}
