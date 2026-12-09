import { StrictMode } from 'react';
import '../../../apps/web/src/styles.css';
import { createRoot } from 'react-dom/client';
import { DashboardMetrics } from '../../../apps/web/src/components/dashboard-metrics';
import type { DashboardSummary } from '../../../apps/web/src/dashboard/dashboard-summary';

const parameter = new URLSearchParams(window.location.search).get('average');
const averageResolutionHours = parameter === null ? null : Number(parameter);
const resolved = averageResolutionHours === null ? 0 : 2;
const data: DashboardSummary = {
  generatedAt: '2026-12-09T12:00:00.000Z',
  assessmentSlaHours: 48,
  openClaims: 12,
  claimsByStatus: {
    SUBMITTED: 12,
    ASSESSMENT: 0,
    DECISION_PENDING: 0,
    ACTION_IN_PROGRESS: 0,
    RESOLVED: resolved,
  },
  claimsByStore: [
    {
      storeId: '11111111-1111-4111-8111-111111111111',
      code: '001',
      name: 'Fictional Store',
      count: 12 + resolved,
    },
  ],
  overdueAssessments: 3,
  averageResolutionHours,
  workQueue: { total: 12, items: [] },
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DashboardMetrics data={data} />
  </StrictMode>,
);
