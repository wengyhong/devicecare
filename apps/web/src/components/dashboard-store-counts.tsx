import type { DashboardSummary } from '@/dashboard/dashboard-summary';

type Props = { stores: DashboardSummary['claimsByStore'] };

export function DashboardStoreCounts({ stores }: Props) {
  const cellClassName =
    'border-b border-slate-200 px-3 py-3 text-left align-top';
  return (
    <section aria-label="Claims by store" className="grid min-w-0 gap-3">
      <h3 className="font-semibold text-slate-900">Claims by store</h3>
      {stores.length === 0 ? (
        <p>No claims available for your assigned access.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="pb-3 text-left text-slate-600">
              All permitted claims, including resolved claims.
            </caption>
            <thead>
              <tr>
                <th scope="col" className={cellClassName}>
                  Store code
                </th>
                <th scope="col" className={cellClassName}>
                  Store name
                </th>
                <th scope="col" className={cellClassName}>
                  Claims
                </th>
              </tr>
            </thead>
            <tbody>
              {stores.map((store) => (
                <tr key={store.storeId}>
                  <th scope="row" className={cellClassName}>
                    {store.code}
                  </th>
                  <td className={`${cellClassName} break-words`}>
                    {store.name}
                  </td>
                  <td className={cellClassName}>{store.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
