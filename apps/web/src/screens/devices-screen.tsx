import { DeviceRegistrationPanel } from '@/components/device-registration-panel';
import { DeviceLookupForm } from '@/components/device-lookup-form';

export default function DevicesScreen({
  accessToken,
  onClaimCreated,
}: {
  accessToken: string;
  onClaimCreated: () => void;
}) {
  return (
    <div className="devices-grid">
      <DeviceRegistrationPanel accessToken={accessToken} />
      <section className="system-card" aria-label="Device lookup">
        <h2>Find a device</h2>
        <p className="panel-intro">
          Look up a registered serial number to review its purchase and submit a
          claim.
        </p>
        <DeviceLookupForm
          accessToken={accessToken}
          onClaimCreated={onClaimCreated}
        />
      </section>
    </div>
  );
}
