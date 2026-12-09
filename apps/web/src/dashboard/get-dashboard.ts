import { apiConfiguration } from '@/config';
import { dashboardSummarySchema } from './dashboard-summary';
import type { DashboardSummary } from './dashboard-summary';

export type GetDashboardResult =
  | { status: 'ready'; data: DashboardSummary }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' };

export async function getDashboard(
  accessToken: string,
  signal?: AbortSignal,
): Promise<GetDashboardResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);

  const response = await fetch(`${apiConfiguration.url}/api/dashboard`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
    signal,
  });

  switch (response.status) {
    case 200: {
      const body: unknown = await response.json();
      return { status: 'ready', data: dashboardSummarySchema.parse(body) };
    }
    case 401:
      return { status: 'unauthenticated' };
    case 403:
      return { status: 'forbidden' };
    default:
      throw new Error('Unable to load dashboard. Please try again.');
  }
}
