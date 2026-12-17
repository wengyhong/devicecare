import type { ClaimDetails } from '@/claims/claim-details';

export function ClaimAssessmentView({
  assessment,
}: {
  assessment: ClaimDetails['assessment'];
}) {
  return (
    <section aria-label="Assessment" className="mt-6 grid gap-3">
      <h3>Assessment</h3>
      <div className="min-w-0">
        {assessment === null ? (
          <p>No assessment recorded yet.</p>
        ) : (
          <dl className="grid gap-3">
            <div>
              <dt className="text-sm text-muted-foreground">Findings</dt>
              <dd className="whitespace-pre-wrap break-words">
                {assessment.findings}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">Assessed by</dt>
              <dd>{assessment.assessor.displayName}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">Completed</dt>
              <dd>
                <time dateTime={assessment.createdAt}>
                  {new Date(assessment.createdAt).toLocaleString()}
                </time>
              </dd>
            </div>
          </dl>
        )}
      </div>
    </section>
  );
}
