import { lazy, Suspense, useState } from 'react';
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
} from 'react-router';
import type { StaffAccess } from '@/auth/staff-access';
import { WorkspaceShell } from './workspace-shell';
import { ScreenErrorBoundary } from './screen-error-boundary';
import { PhotoCacheProvider } from './photo-cache-provider';

const DashboardPanel = lazy(() =>
  import('./dashboard-panel').then((module) => ({
    default: module.DashboardPanel,
  })),
);
const ClaimsScreen = lazy(() => import('../screens/claims-screen'));
const DevicesScreen = lazy(() => import('../screens/devices-screen'));
const ClaimDetailsPanel = lazy(() =>
  import('./claim-details-panel').then((module) => ({
    default: module.ClaimDetailsPanel,
  })),
);
const OutboxEventListPanel = lazy(() =>
  import('./outbox-event-list-panel').then((module) => ({
    default: module.OutboxEventListPanel,
  })),
);
const NotificationPreviewInbox = lazy(() =>
  import('./notification-preview-inbox').then((module) => ({
    default: module.NotificationPreviewInbox,
  })),
);

type Props = { staff: StaffAccess; accessToken: string };

function UnavailableScreen({ denied = false }: { denied?: boolean }) {
  return (
    <section className="system-card">
      <h2>{denied ? 'Access restricted' : 'Page not found'}</h2>
      <p role={denied ? 'alert' : undefined}>
        {denied
          ? 'Your staff role does not have access to this screen.'
          : 'The page you requested does not exist.'}
      </p>
      <Link className="text-link" to="/">
        Return to Overview
      </Link>
    </section>
  );
}

function ClaimScreen({
  staff,
  accessToken,
  onClaimChanged,
}: Props & { onClaimChanged: () => void }) {
  const { claimId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const origin: unknown = location.state?.from;
  // Back to the originating list, including its filter/page; direct links use Claims.
  const backTo =
    typeof origin === 'string' &&
    /^\/(?:claims(?:\?|$)|automation(?:\/|$)|$)/.test(origin)
      ? origin
      : '/claims';
  return (
    <ClaimDetailsPanel
      key={claimId}
      staffRole={staff.role}
      accessToken={accessToken}
      claimId={claimId ?? null}
      onClose={() => void navigate(backTo)}
      canAssignAssessor={staff.role === 'ADMIN'}
      warehouseStaffId={staff.role === 'WAREHOUSE_STAFF' ? staff.staffId : null}
      onClaimChanged={onClaimChanged}
    />
  );
}

export function StaffWorkspace({ staff, accessToken }: Props) {
  const [refreshVersion, setRefreshVersion] = useState(0);
  const refreshClaims = () => setRefreshVersion((current) => current + 1);
  const navigate = useNavigate();
  const location = useLocation();
  const selectClaim = (claimId: string) =>
    void navigate(`/claims/${encodeURIComponent(claimId)}`, {
      state: { from: location.pathname + location.search },
    });
  const canManageDevices =
    staff.role === 'ADMIN' || staff.role === 'STORE_STAFF';
  const isAdmin = staff.role === 'ADMIN';

  return (
    <PhotoCacheProvider>
      <WorkspaceShell staff={staff}>
        <ScreenErrorBoundary key={location.pathname}>
          <Suspense fallback={<p role="status">Loading screen…</p>}>
            <Routes>
              <Route
                path="/"
                element={
                  <DashboardPanel
                    accessToken={accessToken}
                    staffRole={staff.role}
                    refreshVersion={refreshVersion}
                    onSelect={selectClaim}
                  />
                }
              />
              <Route
                path="/claims"
                element={
                  <ClaimsScreen
                    staff={staff}
                    accessToken={accessToken}
                    refreshVersion={refreshVersion}
                    onSelect={selectClaim}
                  />
                }
              />
              <Route
                path="/claims/:claimId"
                element={
                  <ClaimScreen
                    staff={staff}
                    accessToken={accessToken}
                    onClaimChanged={refreshClaims}
                  />
                }
              />
              <Route
                path="/devices"
                element={
                  canManageDevices ? (
                    <DevicesScreen
                      accessToken={accessToken}
                      onClaimCreated={refreshClaims}
                    />
                  ) : (
                    <UnavailableScreen denied />
                  )
                }
              />
              <Route
                path="/automation"
                element={
                  isAdmin ? (
                    <Navigate to="/automation/events" replace />
                  ) : (
                    <UnavailableScreen denied />
                  )
                }
              />
              <Route
                path="/automation/events"
                element={
                  isAdmin ? (
                    <OutboxEventListPanel
                      accessToken={accessToken}
                      onSelectClaim={selectClaim}
                    />
                  ) : (
                    <UnavailableScreen denied />
                  )
                }
              />
              <Route
                path="/automation/previews"
                element={
                  isAdmin ? (
                    <NotificationPreviewInbox
                      accessToken={accessToken}
                      onSelectClaim={selectClaim}
                    />
                  ) : (
                    <UnavailableScreen denied />
                  )
                }
              />
              <Route path="*" element={<UnavailableScreen />} />
            </Routes>
          </Suspense>
        </ScreenErrorBoundary>
      </WorkspaceShell>
    </PhotoCacheProvider>
  );
}
