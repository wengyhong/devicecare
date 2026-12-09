import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Activity,
  ArrowUpRight,
  Boxes,
  Check,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  Database,
  Layers3,
  RefreshCw,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { apiConfiguration } from './config';
import { useAuthSession } from './hooks/use-auth-session';
import SignInForm from './components/sign-in-form';
import { useStaffAccess } from './hooks/use-staff-access';
import SignOutButton from './components/sign-out-button';
import { DeviceRegistrationPanel } from './components/device-registration-panel';
import { DeviceLookupForm } from './components/device-lookup-form';
import { ClaimListPanel } from './components/claim-list-panel';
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
const journey = [
  'Submitted',
  'Assessment',
  'Decision pending',
  'Action in progress',
  'Resolved',
];

export function App() {
  const [claimsRefreshVersion, setClaimsRefreshVersion] = useState(0);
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

  const auth = useAuthSession();
  const staffAccess = useStaffAccess(auth.session?.access_token ?? null);

  let authenticationContent: ReactNode = null;
  if (auth.loading) {
    authenticationContent = <p role="status">Checking session…</p>;
  } else if (!auth.session) {
    authenticationContent = <SignInForm />;
  } else if (staffAccess.status === 'checking') {
    authenticationContent = <p role="status">Checking staff access…</p>;
  } else if (staffAccess.status === 'ready') {
    authenticationContent = (
      <p role="status">
        Staff ID: {staffAccess.staff.staffId}
        <br />
        Role: {staffAccess.staff.role}
        <br />
        Assigned stores: {staffAccess.staff.storeIds.length}
      </p>
    );
  } else if (staffAccess.status === 'unauthenticated') {
    authenticationContent = (
      <p role="alert">
        Your session could not be verified. Please sign out and sign in again.
      </p>
    );
  } else if (staffAccess.status === 'forbidden') {
    authenticationContent = (
      <p role="alert">
        Your account does not have active staff access. Contact an
        administrator.
      </p>
    );
  } else if (staffAccess.status === 'error') {
    authenticationContent = <p role="alert">{staffAccess.message}</p>;
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#main">
          <div className="brand-icon">
            <ShieldCheck size={25} />
          </div>
          <span>
            DeviceCare<span className="brand-sub">RETURNS & WARRANTY</span>
          </span>
        </a>
        <div className="workspace-label">WORKSPACE</div>
        <nav aria-label="Main navigation">
          <a href="#main" className="nav-active">
            <Layers3 size={19} /> Overview <span className="nav-count">01</span>
          </a>
        </nav>
        <div className="coming-nav">
          <span>
            <ClipboardList size={19} /> Claims
          </span>
          <span>
            <Boxes size={19} /> Devices
          </span>
          <span>
            <Wrench size={19} /> Assessments
          </span>
          <small>Available in upcoming stages</small>
        </div>
        <div className="sidebar-bottom">
          <div className="sample-tag">PORTFOLIO PROJECT</div>
          <p>
            Fictional operations.
            <br />
            Built for real-world reliability.
          </p>
          <a href="#foundation">
            <CircleHelp size={17} /> About this workspace
          </a>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div>
            Workspace <ChevronRight size={15} />
            <strong>Overview</strong>
          </div>
          <span className="environment">
            <span /> Local development
          </span>
        </header>
        <main id="main">
          <div className="page-heading">
            <div>
              <p className="eyebrow">YOUR OPERATIONS, CONNECTED</p>
              <h1>A little care. A clear process.</h1>
              <p>One workspace for every device’s next chapter.</p>
            </div>
            <div className="stage-pill">
              <Layers3 size={16} /> Stage 1 of 10
            </div>
          </div>
          <section className="system-card" aria-label="Staff authentication">
            {authenticationContent}
            {!auth.loading && auth.session && <SignOutButton />}
          </section>
          {!auth.loading &&
            auth.session &&
            staffAccess.status === 'ready' &&
            (staffAccess.staff.role === 'STORE_STAFF' ||
              staffAccess.staff.role === 'ADMIN') && (
              <>
                <DeviceRegistrationPanel
                  key={staffAccess.staff.staffId}
                  accessToken={auth.session.access_token}
                />
                <section className="system-card" aria-label="Device lookup">
                  <DeviceLookupForm
                    key={staffAccess.staff.staffId}
                    accessToken={auth.session.access_token}
                    onClaimCreated={() => {
                      setClaimsRefreshVersion((current) => current + 1);
                    }}
                  />
                </section>
              </>
            )}
          {!auth.loading && auth.session && staffAccess.status === 'ready' && (
            <ClaimListPanel
              key={staffAccess.staff.staffId}
              staffRole={staffAccess.staff.role}
              accessToken={auth.session.access_token}
              refreshVersion={claimsRefreshVersion}
              canAssignAssessor={staffAccess.staff.role === 'ADMIN'}
              warehouseStaffId={
                staffAccess.staff.role === 'WAREHOUSE_STAFF'
                  ? staffAccess.staff.staffId
                  : null
              }
            />
          )}
          <section className="hero" aria-labelledby="hero-title">
            <div className="hero-copy">
              <span className="hero-label">
                <span /> FOUNDATION IN PROGRESS
              </span>
              <h2 id="hero-title">
                Good service starts
                <br />
                with a solid foundation.
              </h2>
              <p>
                DeviceCare brings store teams, the warehouse and support
                together — from the first claim to the final resolution.
              </p>
              <a href="#foundation">
                Explore the foundation <ArrowUpRight size={17} />
              </a>
            </div>
            <div className="hero-art" aria-hidden="true">
              <div className="orbit orbit-one" />
              <div className="orbit orbit-two" />
              <div className="device-card">
                <div className="device-camera" />
                <div className="device-screen">
                  <ShieldCheck size={48} strokeWidth={1.3} />
                  <span>Handled with care</span>
                </div>
                <div className="device-line" />
              </div>
              <div className="art-chip chip-check">
                <Check size={18} /> Connected workflow
              </div>
              <div className="art-chip chip-shield">
                <ShieldCheck size={19} /> Every step accounted for
              </div>
            </div>
          </section>
          <section className="system-grid" aria-label="System status">
            <article className="system-card">
              <div className="card-title">
                <span className="icon-box">
                  <Activity size={20} />
                </span>
                <span>Backend connection</span>
                <span className={`connection-dot ${connection.state}`} />
              </div>
              <div role="status" aria-live="polite">
                <h3>
                  {connection.state === 'online'
                    ? 'Connected & ready'
                    : connection.state === 'checking'
                      ? 'Checking connection…'
                      : 'Backend unavailable'}
                </h3>
                <p>
                  {connection.state === 'online'
                    ? `NestJS API is responding. Checked ${connection.checked}.`
                    : (connection.message ??
                      'Contacting the local NestJS health endpoint.')}
                </p>
              </div>
              <Button
                variant="outline"
                disabled={connection.state === 'checking'}
                onClick={() => void checkConnection()}
              >
                <RefreshCw
                  size={15}
                  className={
                    connection.state === 'checking' ? 'animate-spin' : ''
                  }
                />{' '}
                Check connection
              </Button>
            </article>
            <article className="system-card">
              <div className="card-title">
                <span className="icon-box purple">
                  <Database size={20} />
                </span>
                <span>Data & integrations</span>
                <span className="small-label">NEXT UP</span>
              </div>
              <h3>A clean starting point</h3>
              <p>
                Database, sign-in and private storage will be connected in the
                next stages.
              </p>
              <div className="integration-tags">
                <span>PostgreSQL</span>
                <span>Supabase</span>
                <span>Prisma</span>
              </div>
            </article>
          </section>
          <section className="journey-section" aria-labelledby="journey-title">
            <div className="section-heading">
              <div>
                <h2 id="journey-title">One claim. A complete journey.</h2>
                <p>A shared process, with a clear owner at every step.</p>
              </div>
              <span className="small-label">PLANNED WORKFLOW</span>
            </div>
            <ol className="journey">
              {journey.map((step, index) => (
                <li key={step}>
                  <span className="step-number">{index + 1}</span>
                  <strong>{step}</strong>
                  <span className="step-description">
                    {
                      [
                        'Store registers a claim',
                        'Warehouse reviews device',
                        'Authorised outcome recorded',
                        'Repair or replacement tracked',
                        'Case closed with history',
                      ][index]
                    }
                  </span>
                </li>
              ))}
            </ol>
            <div className="policy-note">
              <ShieldCheck size={17} />
              <p>
                Decisions stay with authorised people. Rejections require a
                recorded reason.
              </p>
            </div>
          </section>
          <section id="foundation" className="foundation">
            <div>
              <span className="eyebrow">BUILT WITH INTENTION</span>
              <h2>The foundation is taking shape.</h2>
              <p>
                This is a working local setup. Business features will arrive in
                small, verified stages.
              </p>
            </div>
            <ul>
              <li>
                <Check size={16} /> React + TypeScript frontend
              </li>
              <li>
                <Check size={16} /> NestJS health endpoint
              </li>
              <li>
                <Check size={16} /> Live frontend-to-API check
              </li>
              <li>
                <Check size={16} /> Environment validation
              </li>
            </ul>
          </section>
          <footer>
            <span>
              DeviceCare <span className="footer-dot">·</span> A fictional
              retail operations portfolio
            </span>
            <span>Foundation / v0.1.0</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
