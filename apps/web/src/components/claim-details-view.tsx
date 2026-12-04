import type { ClaimDetails } from '@/claims/claim-details';

type Props = {
  claim: ClaimDetails;
};

const statusLabels: Record<ClaimDetails['status'], string> = {
  SUBMITTED: 'Submitted',
  ASSESSMENT: 'Assessment',
  DECISION_PENDING: 'Decision pending',
  ACTION_IN_PROGRESS: 'Action in progress',
  RESOLVED: 'Resolved',
};

export function ClaimDetailsView({ claim }: Props) {
  const labelClassName = 'text-sm text-slate-600';

  return (
    <dl className="grid gap-4 sm:grid-cols-2">
      <div>
        <dt className={labelClassName}>Claim ID</dt>
        <dd className="break-all">{claim.id}</dd>
      </div>
      <div>
        <dt className={labelClassName}>Type</dt>
        <dd>{claim.type === 'RETURN' ? 'Return' : 'Warranty'}</dd>
      </div>
      <div>
        <dt className={labelClassName}>Status</dt>
        <dd>{statusLabels[claim.status]}</dd>
      </div>
      <div className="sm:col-span-2">
        <dt className={labelClassName}>Current assessor</dt>
        <dd>{claim.assignedAssessor?.displayName ?? 'Not assigned'}</dd>
      </div>
      <div className="sm:col-span-2">
        <dt className={labelClassName}>Description</dt>
        <dd className="whitespace-pre-wrap">{claim.description}</dd>
      </div>
      <div>
        <dt className={labelClassName}>Device serial</dt>
        <dd>{claim.purchase.device.serialNumber}</dd>
      </div>
      <div>
        <dt className={labelClassName}>Brand</dt>
        <dd>{claim.purchase.device.brand}</dd>
      </div>
      <div>
        <dt className={labelClassName}>Model</dt>
        <dd>{claim.purchase.device.modelName}</dd>
      </div>
      <div>
        <dt className={labelClassName}>Store</dt>
        <dd>
          {claim.purchase.store.code} — {claim.purchase.store.name}
        </dd>
      </div>
      <div>
        <dt className={labelClassName}>Purchase date</dt>
        <dd>{claim.purchase.purchasedOn}</dd>
      </div>
      <div>
        <dt className={labelClassName}>Warranty months</dt>
        <dd>{claim.purchase.warrantyMonths}</dd>
      </div>
      <div>
        <dt className={labelClassName}>Submitted</dt>
        <dd>
          <time dateTime={claim.createdAt}>
            {new Date(claim.createdAt).toLocaleString()}
          </time>
        </dd>
      </div>
      <div>
        <dt className={labelClassName}>Last updated</dt>
        <dd>
          <time dateTime={claim.updatedAt}>
            {new Date(claim.updatedAt).toLocaleString()}
          </time>
        </dd>
      </div>
      <div>
        <dt className={labelClassName}>Resolved</dt>
        <dd>
          {claim.resolvedAt === null ? (
            'Not resolved'
          ) : (
            <time dateTime={claim.resolvedAt}>
              {new Date(claim.resolvedAt).toLocaleString()}
            </time>
          )}
        </dd>
      </div>
    </dl>
  );
}
