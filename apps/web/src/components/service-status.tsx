import { RefreshButton } from './ui/refresh-button';
import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { apiConfiguration } from '@/config';

const healthSchema = z.object({
  status: z.literal('ok'),
  service: z.literal('devicecare-api'),
  timestamp: z.iso.datetime(),
  checks: z.object({ database: z.string() }),
});
type Connection = {
  state: 'checking' | 'online' | 'offline';
  checked?: string;
  message?: string;
};

const connectionLabels: Record<Connection['state'], string> = {
  online: 'Connected & ready',
  checking: 'Checking connection…',
  offline: 'Backend unavailable',
};

export function ServiceStatus() {
  const [connection, setConnection] = useState<Connection>(() =>
    apiConfiguration.valid
      ? { state: 'checking' }
      : { state: 'offline', message: apiConfiguration.message },
  );
  const activeRequest = useRef<AbortController | null>(null);
  const checkConnection = useCallback(() => {
    activeRequest.current?.abort();

    const controller = new AbortController();
    activeRequest.current = controller;

    if (!apiConfiguration.valid) return;

    const timeout = window.setTimeout(() => controller.abort(), 5000);

    return fetch(`${apiConfiguration.url}/api/health`, {
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error('Health check returned an error.');
        }

        return response.json();
      })
      .then((body: unknown) => {
        healthSchema.parse(body);

        if (activeRequest.current === controller) {
          setConnection({
            state: 'online',
            checked: new Date().toLocaleTimeString(),
          });
        }
      })
      .catch(() => {
        if (activeRequest.current === controller) {
          setConnection({
            state: 'offline',
            message:
              'Could not reach the API. Start the backend, then try again.',
          });
        }
      })
      .finally(() => {
        window.clearTimeout(timeout);
      });
  }, []);
  useEffect(() => {
    void checkConnection();
    return () => {
      activeRequest.current?.abort();
      activeRequest.current = null;
    };
  }, [checkConnection]);

  return (
    <details className="service-status">
      <summary>
        <span className={`connection-dot ${connection.state}`} />
        {connectionLabels[connection.state]}
      </summary>
      <p role="status">
        {connection.state === 'online'
          ? `Service checked at ${connection.checked}.`
          : (connection.message ?? 'Checking the service connection.')}
      </p>
      <RefreshButton
        label="Check connection"
        loading={connection.state === 'checking'}
        disabled={!apiConfiguration.valid || connection.state === 'checking'}
        onClick={() => {
          setConnection({ state: 'checking' });
          void checkConnection();
        }}
      />
    </details>
  );
}
