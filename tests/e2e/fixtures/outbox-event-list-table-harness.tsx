import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../apps/web/src/styles.css';
import type { OutboxEventSummary } from '../../../apps/web/src/automation/outbox-event-list';
import { OutboxEventListTable } from '../../../apps/web/src/components/outbox-event-list-table';

const parameters = new URLSearchParams(window.location.search);
const items: OutboxEventSummary[] = [
  'PENDING',
  'PROCESSING',
  'DELIVERED',
  'FAILED',
].map((status, index) => ({
  id: `11111111-1111-4111-8111-${String(index + 1).padStart(12, '0')}`,
  claimId: `22222222-2222-4222-8222-${String(index + 1).padStart(12, '0')}`,
  eventType: parameters.has('unsafe')
    ? '<img src=x onerror=alert(1)>'
    : 'claim.submitted',
  status: status as OutboxEventSummary['status'],
  attemptCount: [0, 1, 2, 5][index],
  lastError:
    status === 'FAILED'
      ? parameters.has('long')
        ? 'x'.repeat(1000)
        : parameters.has('unsafe')
          ? '<script>alert(1)</script>'
          : 'network'
      : null,
  createdAt: '2026-12-14T04:00:00.000Z',
  nextAttemptAt: '2026-12-14T04:05:00.000Z',
  deliveredAt: status === 'DELIVERED' ? '2026-12-14T04:02:00.000Z' : null,
}));

function Harness() {
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <>
      <OutboxEventListTable
        items={parameters.has('empty') ? [] : items}
        onSelectClaim={parameters.has('plain') ? undefined : setSelected}
      />
      <output aria-label="Selected claim">{selected ?? 'None'}</output>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);
