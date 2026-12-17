import { ClaimStatusBadge } from './claim-status-badge';
import type { ClaimSummary } from '@/claims/claim-list';

type Props = {
  items: ClaimSummary[];
  onSelect?: (claimId: string) => void;
  showDescription?: boolean;
};

export function ClaimListTable({
  items,
  onSelect,
  showDescription = true,
}: Props) {
  const cellClassName = 'border-b border-border px-3 py-3 text-left align-top';

  return (
    <div className="grid min-w-0 gap-3">
      {showDescription && (
        <p className="text-sm text-muted-foreground">
          Claims available to your account. Submission times are shown in your
          local timezone.
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <caption className="sr-only">
            Claims available to your account
          </caption>
          <thead>
            <tr>
              <th scope="col" className={cellClassName}>
                Claim ID
              </th>
              <th scope="col" className={cellClassName}>
                Device serial
              </th>
              <th scope="col" className={cellClassName}>
                Store
              </th>
              <th scope="col" className={cellClassName}>
                Type
              </th>
              <th scope="col" className={cellClassName}>
                Status
              </th>
              <th scope="col" className={cellClassName}>
                Submitted
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((claim) => {
              const shortId = `${claim.id.slice(0, 8)}…${claim.id.slice(-4)}`;
              return (
                <tr key={claim.id}>
                  <td className={cellClassName}>
                    {onSelect ? (
                      <button
                        type="button"
                        aria-label={claim.id}
                        title={claim.id}
                        className="inline-flex min-h-10 items-center rounded font-mono text-sm font-medium whitespace-nowrap text-primary underline-offset-4 hover:underline"
                        onClick={() => onSelect(claim.id)}
                      >
                        {shortId}
                      </button>
                    ) : (
                      <span
                        title={claim.id}
                        className="font-mono whitespace-nowrap"
                      >
                        {shortId}
                      </span>
                    )}
                  </td>
                  <td className={cellClassName}>{claim.serialNumber}</td>
                  <td className={cellClassName}>
                    {claim.store.code} — {claim.store.name}
                  </td>
                  <td className={cellClassName}>
                    {claim.type === 'RETURN' ? 'Return' : 'Warranty'}
                  </td>
                  <td className={cellClassName}>
                    <ClaimStatusBadge status={claim.status} />
                  </td>
                  <td className={cellClassName}>
                    <time dateTime={claim.createdAt}>
                      {new Date(claim.createdAt).toLocaleString()}
                    </time>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
