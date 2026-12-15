import { useState } from 'react';
import type { StaffAccess } from '@/auth/staff-access';
import { DashboardPanel } from './dashboard-panel';
import { DeviceRegistrationPanel } from './device-registration-panel';
import { DeviceLookupForm } from './device-lookup-form';
import { ClaimListPanel } from './claim-list-panel';
import { ClaimDetailsPanel } from './claim-details-panel';
import { OutboxEventListPanel } from './outbox-event-list-panel';
import { NotificationPreviewInbox } from './notification-preview-inbox';

type Props = { staff: StaffAccess; accessToken: string };

export function StaffWorkspace({ staff, accessToken }: Props) {
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [selectedClaimId, setSelectedClaimId] = useState<string | null>(null);
  const refreshClaims = () => setRefreshVersion((current) => current + 1);
  const canAssignAssessor = staff.role === 'ADMIN';
  const warehouseStaffId =
    staff.role === 'WAREHOUSE_STAFF' ? staff.staffId : null;
  return (
    <>
      <DashboardPanel
        accessToken={accessToken}
        staffRole={staff.role}
        refreshVersion={refreshVersion}
        onSelect={setSelectedClaimId}
      />
      {(staff.role === 'STORE_STAFF' || staff.role === 'ADMIN') && (
        <>
          <DeviceRegistrationPanel accessToken={accessToken} />
          <section className="system-card" aria-label="Device lookup">
            <DeviceLookupForm
              accessToken={accessToken}
              onClaimCreated={refreshClaims}
            />
          </section>
        </>
      )}
      <ClaimListPanel
        staffRole={staff.role}
        accessToken={accessToken}
        refreshVersion={refreshVersion}
        canAssignAssessor={canAssignAssessor}
        warehouseStaffId={warehouseStaffId}
        onSelect={setSelectedClaimId}
      />
      {staff.role === 'ADMIN' && (
        <>
          <OutboxEventListPanel
            accessToken={accessToken}
            onSelectClaim={setSelectedClaimId}
          />
          <NotificationPreviewInbox
            accessToken={accessToken}
            onSelectClaim={setSelectedClaimId}
          />
        </>
      )}
      <ClaimDetailsPanel
        staffRole={staff.role}
        accessToken={accessToken}
        claimId={selectedClaimId}
        onClose={() => setSelectedClaimId(null)}
        canAssignAssessor={canAssignAssessor}
        warehouseStaffId={warehouseStaffId}
        onClaimChanged={refreshClaims}
      />
    </>
  );
}
