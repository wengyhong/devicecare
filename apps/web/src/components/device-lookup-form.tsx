import { useState } from 'react';
import type { SubmitEvent } from 'react';
import { Button } from '@/components/ui/button';
import type { RegisteredDevice } from '@/devices/registered-device';
import { lookupDevice } from '@/devices/lookup-device';
import { ClaimSubmissionForm } from './claim-submission-form';

type Props = {
  accessToken: string;
  onClaimCreated?: () => void;
};
export function DeviceLookupForm({ accessToken, onClaimCreated }: Props) {
  const [serial, setSerial] = useState('');
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [device, setDevice] = useState<RegisteredDevice | null>(null);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    setErrorMessage(null);
    setDevice(null);

    setPending(true);

    try {
      const result = await lookupDevice(serial, accessToken);

      switch (result.status) {
        case 'found':
          setDevice(result.device);
          break;
        case 'invalid':
          setErrorMessage('Enter a valid serial number.');
          break;
        case 'unauthenticated':
          setErrorMessage(
            'Your session could not be verified. Please sign out and sign in again.',
          );
          break;
        case 'forbidden':
          setErrorMessage('You do not have permission to look up devices.');
          break;
        case 'not_found':
          setErrorMessage('No device was found in your permitted stores.');
          break;
      }
    } catch {
      setErrorMessage('Unable to look up the device. Please try again.');
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <form
        aria-labelledby="device-lookup-title"
        aria-busy={pending}
        className="grid gap-4"
        onSubmit={handleSubmit}
      >
        <h2 id="device-lookup-title">Find device</h2>
        {errorMessage && <p role="alert">{errorMessage}</p>}
        {device && (
          <>
            <p role="status">Device {device.serialNumber} found.</p>
            <dl className="grid gap-3 sm:grid-cols-2">
              <div>
                <dt className="text-sm text-slate-600">Serial number</dt>
                <dd>{device.serialNumber}</dd>
              </div>
              <div>
                <dt className="text-sm text-slate-600">Brand</dt>
                <dd>{device.brand}</dd>
              </div>
              <div>
                <dt className="text-sm text-slate-600">Model</dt>
                <dd>{device.modelName}</dd>
              </div>
              <div>
                <dt className="text-sm text-slate-600">Purchase date</dt>
                <dd>{device.purchase.purchasedOn}</dd>
              </div>
              <div>
                <dt className="text-sm text-slate-600">Warranty months</dt>
                <dd>{device.purchase.warrantyMonths}</dd>
              </div>
            </dl>
          </>
        )}
        <div className="grid gap-1">
          <label htmlFor="lookup-serial">Serial number</label>
          <input
            id="lookup-serial"
            name="serialNumber"
            type="text"
            required
            disabled={pending}
            maxLength={100}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
            value={serial}
            onChange={(event) => setSerial(event.target.value)}
          />
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? 'Searching…' : 'Find device'}
        </Button>
      </form>
      {device && (
        <ClaimSubmissionForm
          key={device.purchase.id}
          purchaseRecordId={device.purchase.id}
          accessToken={accessToken}
          onCreated={onClaimCreated}
        />
      )}
    </>
  );
}
