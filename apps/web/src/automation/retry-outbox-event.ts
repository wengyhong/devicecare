import { apiConfiguration } from '@/config';
import { outboxEventRetrySchema } from './outbox-event-retry';
import type { OutboxEventRetry } from './outbox-event-retry';

export type RetryOutboxEventResult =
  | { status: 'ready'; data: OutboxEventRetry }
  | { status: 'invalid' }
  | { status: 'unauthenticated' }
  | { status: 'forbidden' }
  | { status: 'not_found' }
  | { status: 'conflict' };

export async function retryOutboxEvent(
  eventId: string,
  expectedAttemptCount: number,
  accessToken: string,
  signal?: AbortSignal,
): Promise<RetryOutboxEventResult> {
  if (!apiConfiguration.valid) throw new Error(apiConfiguration.message);

  const response = await fetch(
    `${apiConfiguration.url}/api/automation/events/${encodeURIComponent(eventId)}/retry`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ expectedAttemptCount }),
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
    case 409:
      return { status: 'conflict' };
    case 200: {
      const body: unknown = await response.json();
      const data = outboxEventRetrySchema.parse(body);
      if (
        data.eventId !== eventId ||
        data.attemptCount !== expectedAttemptCount
      ) {
        throw new Error(
          'Unable to confirm the retry. Refresh the event before trying again.',
        );
      }
      return { status: 'ready', data };
    }
    default:
      throw new Error(
        'Unable to confirm the retry. Refresh the event before trying again.',
      );
  }
}
