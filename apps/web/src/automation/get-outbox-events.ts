import { apiConfiguration } from '@/config';
import { outboxEventListSchema } from './outbox-event-list';
import type { OutboxEventList, OutboxStatus } from './outbox-event-list';

export type GetOutboxEventsQuery = {
  page: number;
  pageSize: number;
  status?: OutboxStatus;
};

export type GetOutboxEventsResult =
  | { status: 'ready'; data: OutboxEventList }
  | { status: 'invalid' }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' };

export async function getOutboxEvents(
  query: GetOutboxEventsQuery,
  accessToken: string,
  signal?: AbortSignal,
): Promise<GetOutboxEventsResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);

  const parameters = new URLSearchParams({
    page: String(query.page),
    pageSize: String(query.pageSize),
  });
  if (query.status !== undefined) parameters.set('status', query.status);

  const response = await fetch(
    `${apiConfiguration.url}/api/automation/events?${parameters}`,
    {
      method: 'GET',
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
      return { status: 'ready', data: outboxEventListSchema.parse(body) };
    }
    default:
      throw new Error('Unable to load automation events. Please try again.');
  }
}
