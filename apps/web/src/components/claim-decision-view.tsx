import type { ClaimDetails } from '@/claims/claim-details';

export function ClaimDecisionView({
  decision,
}: {
  decision: ClaimDetails['decision'];
}) {
  const labels = {
    REPAIR: 'Repair',
    REPLACEMENT: 'Replacement',
    REJECTION: 'Rejection',
  };
  return (
    <section aria-label="Decision" className="mt-6 grid gap-3">
      <h3>Decision</h3>
      <div className="min-w-0">
        {decision === null ? (
          <p>No decision recorded yet.</p>
        ) : (
          <dl className="grid gap-3">
            <div>
              <dt className="text-sm text-muted-foreground">Outcome</dt>
              <dd>{labels[decision.outcome]}</dd>
            </div>
            {decision.outcome === 'REJECTION' && (
              <div>
                <dt className="text-sm text-muted-foreground">
                  Rejection reason
                </dt>
                <dd className="whitespace-pre-wrap break-words">
                  {decision.rejectionReason}
                </dd>
              </div>
            )}
            <div>
              <dt className="text-sm text-muted-foreground">Decided by</dt>
              <dd>{decision.decidedBy.displayName}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">Recorded</dt>
              <dd>
                <time dateTime={decision.createdAt}>
                  {new Date(decision.createdAt).toLocaleString()}
                </time>
              </dd>
            </div>
          </dl>
        )}
      </div>
    </section>
  );
}
