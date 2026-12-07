import type { RegistrationStore } from '@/devices/get-registration-stores';
import { Button } from '@/components/ui/button';
import { useState, type SubmitEvent } from 'react';
import type { RegisteredDevice } from '@/devices/registered-device';
import { registerDevice } from '@/devices/register-device';

type Props = {
  stores: RegistrationStore[];
  accessToken: string;
};

export function RegistrationForm({ stores, accessToken }: Props) {
  const [form, setForm] = useState({
    storeId: '',
    serialNumber: '',
    brand: '',
    modelName: '',
    purchasedOn: '',
    warrantyMonths: '12',
  });

  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createdDevice, setCreatedDevice] = useState<RegisteredDevice | null>(
    null,
  );

  function updateField(field: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    setErrorMessage(null);
    setCreatedDevice(null);

    if (!stores.some((store) => store.id === form.storeId)) {
      setErrorMessage('Select an available store.');
      return;
    }

    setPending(true);
    try {
      const result = await registerDevice(
        { ...form, warrantyMonths: Number(form.warrantyMonths) },
        accessToken,
      );

      switch (result.status) {
        case 'created':
          setCreatedDevice(result.device);
          setForm((current) => ({
            ...current,
            serialNumber: '',
            brand: '',
            modelName: '',
            purchasedOn: '',
          }));
          break;
        case 'invalid':
          setErrorMessage('Check the registration fields and try again.');
          break;
        case 'unauthenticated':
          setErrorMessage(
            'Your session could not be verified. Please sign out and sign in again.',
          );
          break;
        case 'forbidden':
          setErrorMessage(
            'You do not have permission to register devices for this store.',
          );
          break;
        case 'store_not_found':
          setErrorMessage(
            'The selected store is no longer available. Refresh the page and choose an available store.',
          );
          break;
        case 'conflict':
          setErrorMessage(
            'Registration conflicts with an existing record. Check the serial number.',
          );
          break;
      }
    } catch {
      setErrorMessage(
        'Unable to confirm device registration. Check whether it was saved before trying again.',
      );
    } finally {
      setPending(false);
    }
  }

  const controlClassName =
    'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500';

  return (
    <form
      aria-labelledby="device-registration-title"
      aria-busy={pending}
      className="grid gap-4"
      onSubmit={handleSubmit}
    >
      <h2 id="device-registration-title">Register device</h2>
      {errorMessage && <p role="alert">{errorMessage}</p>}
      {createdDevice && (
        <p role="status">
          Device {createdDevice.serialNumber} registered successfully.
        </p>
      )}

      <fieldset disabled={pending} className="grid gap-4">
        <div className="grid gap-1">
          <label htmlFor="registration-store">Store</label>
          <select
            id="registration-store"
            name="storeId"
            required
            className={controlClassName}
            value={form.storeId}
            onChange={(event) => updateField('storeId', event.target.value)}
          >
            <option value="" disabled>
              Select a store
            </option>
            {stores.map((store) => (
              <option key={store.id} value={store.id}>
                {store.code} — {store.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid gap-1">
          <label htmlFor="registration-serial">Serial number</label>
          <input
            id="registration-serial"
            name="serialNumber"
            type="text"
            required
            maxLength={100}
            className={controlClassName}
            value={form.serialNumber}
            onChange={(event) =>
              updateField('serialNumber', event.target.value)
            }
          />
        </div>

        <div className="grid gap-1">
          <label htmlFor="registration-brand">Brand</label>
          <input
            id="registration-brand"
            name="brand"
            type="text"
            required
            maxLength={100}
            className={controlClassName}
            value={form.brand}
            onChange={(event) => updateField('brand', event.target.value)}
          />
        </div>

        <div className="grid gap-1">
          <label htmlFor="registration-model">Model</label>
          <input
            id="registration-model"
            name="modelName"
            type="text"
            required
            maxLength={100}
            className={controlClassName}
            value={form.modelName}
            onChange={(event) => updateField('modelName', event.target.value)}
          />
        </div>

        <div className="grid gap-1">
          <label htmlFor="registration-purchased-on">Purchase date</label>
          <input
            id="registration-purchased-on"
            name="purchasedOn"
            type="date"
            required
            className={controlClassName}
            value={form.purchasedOn}
            onChange={(event) => updateField('purchasedOn', event.target.value)}
          />
        </div>

        <div className="grid gap-1">
          <label htmlFor="registration-warranty">Warranty months</label>
          <input
            id="registration-warranty"
            name="warrantyMonths"
            type="number"
            required
            min={1}
            max={2147483647}
            step={1}
            className={controlClassName}
            value={form.warrantyMonths}
            onChange={(event) =>
              updateField('warrantyMonths', event.target.value)
            }
          />
        </div>

        <Button type="submit" disabled={pending}>
          {pending ? 'Registering…' : 'Register device'}
        </Button>
      </fieldset>
    </form>
  );
}
