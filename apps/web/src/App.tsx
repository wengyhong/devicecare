import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { ShieldCheck } from 'lucide-react';
import { useAuthSession } from './hooks/use-auth-session';
import { useStaffAccess } from './hooks/use-staff-access';
import SignInForm from './components/sign-in-form';
import SignOutButton from './components/sign-out-button';
import { StaffWorkspace } from './components/staff-workspace';
import { ServiceStatus } from './components/service-status';

export function App() {
  const auth = useAuthSession();
  const staffAccess = useStaffAccess(auth.session?.access_token ?? null);
  const location = useLocation();
  useEffect(() => {
    if (staffAccess.status !== 'ready') document.title = 'Sign in | DeviceCare';
  }, [staffAccess.status]);
  // Only retain an in-app path. Credentials never belong in route state or URLs.
  const requestedPath: unknown = location.state?.returnTo;
  const returnTo =
    typeof requestedPath === 'string' &&
    requestedPath.startsWith('/') &&
    !requestedPath.startsWith('//') &&
    !requestedPath.startsWith('/sign-in')
      ? requestedPath
      : '/';
  let content: ReactNode;

  if (auth.loading) {
    content = <p role="status">Checking session…</p>;
  } else if (!auth.session) {
    if (location.pathname !== '/sign-in')
      return (
        <Navigate
          to="/sign-in"
          replace
          state={{ returnTo: location.pathname + location.search }}
        />
      );
    content = <SignInForm />;
  } else if (staffAccess.status === 'ready') {
    if (location.pathname === '/sign-in')
      return <Navigate to={returnTo} replace />;
    return (
      <StaffWorkspace
        key={`${staffAccess.staff.staffId}:${auth.session.access_token}`}
        staff={staffAccess.staff}
        accessToken={auth.session.access_token}
      />
    );
  } else if (staffAccess.status === 'unauthenticated') {
    content = (
      <p role="alert">
        Your session could not be verified. Please sign out and sign in again.
      </p>
    );
  } else if (staffAccess.status === 'forbidden') {
    content = (
      <p role="alert">
        Your account does not have active staff access. Contact an
        administrator.
      </p>
    );
  } else if (staffAccess.status === 'error') {
    content = <p role="alert">{staffAccess.message}</p>;
  } else {
    content = <p role="status">Checking staff access…</p>;
  }

  return (
    <main className="auth-shell">
      <div className="auth-intro">
        <ShieldCheck size={40} aria-hidden="true" />
        <p className="eyebrow">DEVICECARE</p>
        <h1>
          Every claim.
          <br />A clear next step.
        </h1>
        <p>
          One workspace for stores, warehouse teams, and support to care for
          devices from submission to resolution.
        </p>
        <span className="portfolio-label">Fictional portfolio application</span>
      </div>
      <div className="auth-card">
        <section aria-label="Staff authentication">
          {content}
          {auth.session && <SignOutButton />}
        </section>
        <ServiceStatus />
      </div>
    </main>
  );
}
