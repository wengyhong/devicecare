import type { ReactNode } from 'react';
import { useRegistrationStores } from '@/hooks/use-registration-stores';
import { RegistrationForm } from './device-registration-form';

type Props = {
  accessToken: string;
};

export function DeviceRegistrationPanel({ accessToken }: Props) {
  const result = useRegistrationStores(accessToken);

  if (result.status === 'signed_out') return null;

  let content: ReactNode = null;
  switch (result.status) {
    case 'checking':
      content = <p role="status">Loading available stores…</p>;
      break;
    case 'unauthenticated':
      content = (
        <p role="alert">
          Your session could not be verified. Please sign out and sign in again.
        </p>
      );
      break;
    case 'forbidden':
      content = (
        <p role="alert">You do not have permission to register devices.</p>
      );
      break;
    case 'error':
      content = <p role="alert">{result.message}</p>;
      break;
    case 'ready':
      if (result.stores.length === 0) {
        content = (
          <p role="status">
            No stores are available for registration. Contact an administrator.
          </p>
        );
      } else {
        content = (
          <RegistrationForm stores={result.stores} accessToken={accessToken} />
        );
      }
      break;
  }

  return (
    <section className="system-card" aria-label="Device registration">
      {content}
    </section>
  );
}
