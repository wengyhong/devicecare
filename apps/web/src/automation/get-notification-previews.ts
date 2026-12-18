import { apiConfiguration } from '@/config';
import { notificationPreviewListSchema } from './notification-preview-list';
import type { NotificationPreviewList } from './notification-preview-list';

export type NotificationPreviewQuery = { page: number; pageSize: number };
export type GetNotificationPreviewsResult =
  | { status: 'ready'; data: NotificationPreviewList }
  | { status: 'invalid' }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' };

export async function getNotificationPreviews(
  query: NotificationPreviewQuery,
  accessToken: string,
  signal?: AbortSignal,
): Promise<GetNotificationPreviewsResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);

  const params = new URLSearchParams({
    page: String(query.page),
    pageSize: String(query.pageSize),
  });
  const response = await fetch(
    `${apiConfiguration.url}/api/automation/notification-previews?${params}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal,
    },
  );

  switch (response.status) {
    case 400:
      return { status: 'invalid' };
    case 401:
      return { status: 'unauthenticated' };
    case 403:
      return { status: 'forbidden' };
    case 200: {
      const body: unknown = await response.json();
      return {
        status: 'ready',
        data: notificationPreviewListSchema.parse(body),
      };
    }
    default:
      throw new Error(
        'Unable to load notification previews. Please try again.',
      );
  }
}
