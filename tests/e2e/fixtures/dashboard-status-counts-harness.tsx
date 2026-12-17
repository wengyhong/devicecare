import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import '../../../apps/web/src/styles.css';
import { DashboardStatusCounts } from '../../../apps/web/src/components/dashboard-status-counts';

const empty = new URLSearchParams(window.location.search).has('empty');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <DashboardStatusCounts
        counts={{
          SUBMITTED: empty ? 0 : 7,
          ASSESSMENT: empty ? 0 : 3,
          DECISION_PENDING: 0,
          ACTION_IN_PROGRESS: empty ? 0 : 2,
          RESOLVED: empty ? 0 : 11,
        }}
      />
    </BrowserRouter>
  </StrictMode>,
);
