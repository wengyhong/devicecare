import { apiConfiguration } from '@/config';
import { StaffAccess, staffAccessSchema } from './staff-access';

export type StaffAccessResult =
  | { status: 'ready'; staff: StaffAccess }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' };

export async function getStaffAccess(
  accessToken: string,
  signal: AbortSignal,
): Promise<StaffAccessResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);

  const response = await fetch(`${apiConfiguration.url}/api/auth/me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal,
  });

  if (response.status === 401) {
    return { status: 'unauthenticated' };
  }

  if (response.status === 403) {
    return { status: 'forbidden' };
  }

  if (!response.ok) {
    throw new Error('Unable to check staff access. Please try again.');
  }

  const body: unknown = await response.json();
  return { status: 'ready', staff: staffAccessSchema.parse(body) };
}
