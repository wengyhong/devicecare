import { ClaimStatusBadge } from './claim-status-badge';
import type { ClaimDetails } from '@/claims/claim-details';

type Props = {
  claim: ClaimDetails;
};

export function ClaimDetailsView({ claim }: Props) {
  const labelClassName = 'text-sm text-muted-foreground';

  return (
    <div role="group" aria-label="Claim facts" className="grid gap-6">
      <dl className="grid gap-4 sm:grid-cols-2">
        <div>
          <dt className={labelClassName}>Claim ID</dt>
          <dd className="break-all">{claim.id}</dd>
        </div>
        <div>
          <dt className={labelClassName}>Status</dt>
          <dd>
            <ClaimStatusBadge status={claim.status} />
          </dd>
        </div>
      </dl>
      <div className="grid gap-6 md:grid-cols-2">
        <section
          aria-label="Device and purchase"
          className="min-w-0 rounded-xl border border-border p-4"
        >
          <h3 className="mb-4">Device and purchase</h3>
          <dl className="grid gap-4 sm:grid-cols-2">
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
              <dt className={labelClassName}>Purchase date</dt>
              <dd>{claim.purchase.purchasedOn}</dd>
            </div>
            <div>
              <dt className={labelClassName}>Warranty months</dt>
              <dd>{claim.purchase.warrantyMonths}</dd>
            </div>
          </dl>
        </section>
        <section
          aria-label="Claim information"
          className="min-w-0 rounded-xl border border-border p-4"
        >
          <h3 className="mb-4">Claim information</h3>
          <dl className="grid gap-4">
            <div>
              <dt className={labelClassName}>Store</dt>
              <dd>
                {claim.purchase.store.code} — {claim.purchase.store.name}
              </dd>
            </div>
            <div>
              <dt className={labelClassName}>Current assessor</dt>
              <dd className="break-words">
                {claim.assignedAssessor?.displayName ?? 'Not assigned'}
              </dd>
            </div>
            <div>
              <dt className={labelClassName}>Type</dt>
              <dd>{claim.type === 'RETURN' ? 'Return' : 'Warranty'}</dd>
            </div>
            <div>
              <dt className={labelClassName}>Description</dt>
              <dd className="whitespace-pre-wrap break-words">
                {claim.description}
              </dd>
            </div>
          </dl>
        </section>
      </div>
      <dl className="grid gap-4 border-t border-border pt-4 sm:grid-cols-3">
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
    </div>
  );
}
