import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import {
  Boxes,
  ClipboardList,
  LayoutDashboard,
  Menu,
  ShieldCheck,
  Workflow,
  X,
} from 'lucide-react';
import type { StaffAccess } from '@/auth/staff-access';
import SignOutButton from './sign-out-button';
import { ServiceStatus } from './service-status';
import { Button } from './ui/button';

const roleLabels: Record<StaffAccess['role'], string> = {
  ADMIN: 'Administrator',
  STORE_STAFF: 'Store staff',
  WAREHOUSE_STAFF: 'Warehouse staff',
  SUPPORT_STAFF: 'Support staff',
};

function Navigation({
  staff,
  onNavigate,
}: {
  staff: StaffAccess;
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label="Main navigation" className="workspace-nav">
      <NavLink to="/" end onClick={onNavigate}>
        <LayoutDashboard size={19} aria-hidden="true" />
        Overview
      </NavLink>
      <NavLink to="/claims" onClick={onNavigate}>
        <ClipboardList size={19} aria-hidden="true" />
        Claims
      </NavLink>
      {(staff.role === 'ADMIN' || staff.role === 'STORE_STAFF') && (
        <NavLink to="/devices" onClick={onNavigate}>
          <Boxes size={19} aria-hidden="true" />
          Devices
        </NavLink>
      )}
      {staff.role === 'ADMIN' && (
        <NavLink to="/automation" onClick={onNavigate}>
          <Workflow size={19} aria-hidden="true" />
          Automation
        </NavLink>
      )}
    </nav>
  );
}

function MobileNavigation({ staff }: { staff: StaffAccess }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <div className="mobile-navigation">
      <Button
        ref={trigger}
        type="button"
        variant="outline"
        aria-expanded={open}
        aria-controls="mobile-nav"
        onClick={() => setOpen(!open)}
      >
        <span aria-hidden="true">
          {open ? <X size={18} /> : <Menu size={18} />}
        </span>
        {open ? 'Close navigation' : 'Open navigation'}
      </Button>
      {open && (
        <div
          id="mobile-nav"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setOpen(false);
              trigger.current?.focus();
            }
          }}
        >
          <Navigation staff={staff} onNavigate={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}

export function WorkspaceShell({
  staff,
  children,
}: {
  staff: StaffAccess;
  children: ReactNode;
}) {
  const location = useLocation();
  const main = useRef<HTMLElement>(null);
  let title = 'Page not found';
  let description = 'Find your way back to the workspace.';
  if (location.pathname === '/') {
    title = 'Overview';
    description = 'Your claims at a glance. See what needs attention next.';
  } else if (location.pathname === '/claims') {
    title = 'Claims';
    description = 'Track and manage claims within your permitted scope.';
  } else if (location.pathname.startsWith('/claims/')) {
    title = 'Claim details';
    description =
      'Review the record, follow its history, and take the next permitted action.';
  } else if (location.pathname === '/devices') {
    title = 'Devices';
    description = 'Register a purchase or find a device to start a claim.';
  } else if (location.pathname.startsWith('/automation')) {
    title = 'Automation';
    description =
      'Monitor deliveries, investigate failures, and review notification previews.';
  }

  useEffect(() => {
    document.title = `${title} | DeviceCare`;
    main.current?.scrollTo({ top: 0, left: 0 });
    main.current?.focus();
  }, [location.pathname, title]);

  return (
    <div className="workspace-shell">
      <a className="skip-link" href="#workspace-main">
        Skip to main content
      </a>
      <aside className="workspace-sidebar">
        <Link className="brand" to="/">
          <span className="brand-icon">
            <ShieldCheck size={25} aria-hidden="true" />
          </span>
          <span>
            DeviceCare<small>RETURNS & WARRANTY</small>
          </span>
        </Link>
        <p className="nav-caption">WORKSPACE</p>
        <Navigation staff={staff} />
        <div className="sidebar-note">
          <ShieldCheck size={20} aria-hidden="true" />
          <p>
            A clear history.
            <br />A considered decision.
          </p>
          <span className="portfolio-label">
            Fictional portfolio application
          </span>
        </div>
      </aside>
      <div className="workspace-body">
        <header className="workspace-header">
          <Link className="mobile-brand" to="/">
            DeviceCare
          </Link>
          <span className="workspace-context">Store · Warehouse · Support</span>
          <div className="account-actions">
            <span className="role-badge">{roleLabels[staff.role]}</span>
            <SignOutButton />
          </div>
        </header>
        <MobileNavigation key={location.pathname} staff={staff} />
        <main
          id="workspace-main"
          ref={main}
          tabIndex={-1}
          className="workspace-main"
        >
          <div className="screen-heading">
            <p className="eyebrow">YOUR WORKSPACE</p>
            <h1>{title}</h1>
            <p>{description}</p>
          </div>
          {staff.role === 'ADMIN' &&
            location.pathname.startsWith('/automation') && (
              <nav aria-label="Automation sections" className="section-tabs">
                <NavLink to="/automation/events">Events & retries</NavLink>
                <NavLink to="/automation/previews">
                  Notification previews
                </NavLink>
              </nav>
            )}
          <div className="screen-content">{children}</div>
        </main>
        <footer className="workspace-footer">
          <details>
            <summary>Account details</summary>
            <section aria-label="Staff authentication">
              <p>
                Staff ID: {staff.staffId}
                <br />
                Role: {staff.role}
                <br />
                Assigned stores: {staff.storeIds.length}
              </p>
            </section>
          </details>
          <ServiceStatus />
          <span>DeviceCare · Fictional policies and sample data</span>
        </footer>
      </div>
    </div>
  );
}
