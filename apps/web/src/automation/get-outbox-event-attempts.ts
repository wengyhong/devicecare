import { apiConfiguration } from '@/config';
import { outboxEventAttemptsSchema } from './outbox-event-attempts';
import type { OutboxEventAttempts } from './outbox-event-attempts';

export type GetOutboxEventAttemptsResult =
  | { status: 'ready'; data: OutboxEventAttempts }
  | { status: 'invalid' }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' }
  | { status: 'not_found' };

export async function getOutboxEventAttempts(
  eventId: string,
  accessToken: string,
  signal?: AbortSignal,
): Promise<GetOutboxEventAttemptsResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);

  const response = await fetch(
    `${apiConfiguration.url}/api/automation/events/${encodeURIComponent(eventId)}/attempts`,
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
    case 404:
      return { status: 'not_found' };
    case 200: {
      const body: unknown = await response.json();
      return { status: 'ready', data: outboxEventAttemptsSchema.parse(body) };
    }
    default:
      throw new Error('Unable to load delivery attempts. Please try again.');
  }
}
