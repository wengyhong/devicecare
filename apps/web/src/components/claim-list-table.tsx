import type { ClaimSummary } from '@/claims/claim-list';
import { Button } from './ui/button';

type Props = {
  items: ClaimSummary[];
  onSelect?: (claimId: string) => void;
};

const statusLabels: Record<ClaimSummary['status'], string> = {
  SUBMITTED: 'Submitted',
  ASSESSMENT: 'Assessment',
  DECISION_PENDING: 'Decision pending',
  ACTION_IN_PROGRESS: 'Action in progress',
  RESOLVED: 'Resolved',
};

export function ClaimListTable({ items, onSelect }: Props) {
  const cellClassName =
    'border-b border-slate-200 px-3 py-3 text-left align-top';

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="pb-3 text-left text-slate-600">
          Claims available to your account. Submission times are shown in your
          local timezone.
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
          {items.map((claim) => (
            <tr key={claim.id}>
              <td className={`${cellClassName} break-all`}>
                {onSelect ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => onSelect(claim.id)}
                  >
                    {claim.id}
                  </Button>
                ) : (
                  claim.id
                )}
              </td>
              <td className={cellClassName}>{claim.serialNumber}</td>
              <td className={cellClassName}>
                {claim.store.code} — {claim.store.name}
              </td>
              <td className={cellClassName}>
                {claim.type === 'RETURN' ? 'Return' : 'Warranty'}
              </td>
              <td className={cellClassName}>{statusLabels[claim.status]}</td>
              <td className={cellClassName}>
                <time dateTime={claim.createdAt}>
                  {new Date(claim.createdAt).toLocaleString()}
                </time>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
