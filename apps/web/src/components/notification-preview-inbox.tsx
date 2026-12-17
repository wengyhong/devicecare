import { RefreshButton } from './ui/refresh-button';
import { useState } from 'react';
import { useNotificationPreviews } from '@/hooks/use-notification-previews';
import { Button } from './ui/button';

const pageSize = 20;
const errorMessages = {
  invalid: 'The inbox page is invalid.',
  unauthenticated:
    'Your session could not be verified. Please sign out and sign in again.',
  forbidden: 'Admin access is required to view notification previews.',
  error: 'Unable to load notification previews. Please try again.',
};

type Props = { accessToken: string; onSelectClaim: (claimId: string) => void };

export function NotificationPreviewInbox({
  accessToken,
  onSelectClaim,
}: Props) {
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);
  const result = useNotificationPreviews(
    accessToken,
    { page, pageSize },
    refreshKey,
  );
  if (result.status === 'signed_out') return null;

  const loading = result.status === 'checking';
  const data = result.status === 'ready' ? result.data : null;

  return (
    <section
      className="system-card min-w-0"
      aria-label="Notification preview inbox"
      aria-busy={loading}
    >
      <div className="flex items-center justify-between gap-3">
        <h2>Notification preview inbox</h2>
        <RefreshButton
          label="Refresh previews"
          loading={loading}
          disabled={loading}
          onClick={() => setRefreshKey((current) => current + 1)}
        />
      </div>
      <p className="text-sm text-muted-foreground">
        Development previews only. No customer messages are sent.
      </p>
      {result.status === 'checking' && (
        <p role="status">Loading notification previews…</p>
      )}
      {result.status !== 'checking' && result.status !== 'ready' && (
        <p role="alert">{errorMessages[result.status]}</p>
      )}
      {data && (
        <>
          {data.items.length === 0 ? (
            <p role="status">No notification previews on this page.</p>
          ) : (
            <ul className="grid gap-3">
              {data.items.map((preview) => (
                <li
                  key={preview.id}
                  className="grid min-w-0 gap-2 rounded-lg border border-border p-4"
                >
                  <h3 className="break-words font-semibold">{preview.title}</h3>
                  <p className="whitespace-pre-wrap break-words">
                    {preview.body}
                  </p>
                  <time
                    className="text-sm text-muted-foreground"
                    dateTime={preview.createdAt}
                  >
                    {new Date(preview.createdAt).toLocaleString()}
                  </time>
                  <Button
                    type="button"
                    variant="outline"
                    className="justify-self-start"
                    onClick={() => onSelectClaim(preview.claimId)}
                  >
                    View claim
                    <span className="sr-only"> {preview.claimId}</span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <p role="status" aria-label="Notification preview page">
            Page {data.page} · {data.total} previews
          </p>
        </>
      )}
      <nav
        className="flex flex-wrap gap-3"
        aria-label="Notification preview pagination"
      >
        <Button
          type="button"
          variant="outline"
          disabled={!data || page <= 1}
          onClick={() => setPage((current) => current - 1)}
        >
          Previous
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={!data || page >= 10_000 || page * pageSize >= data.total}
          onClick={() => setPage((current) => current + 1)}
        >
          Next
        </Button>
      </nav>
    </section>
  );
}
