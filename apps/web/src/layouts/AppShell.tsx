import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';

interface AppShellProps {
  children: ReactNode;
}

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', phase: 'Phase 1' },
  { to: '/groups', label: 'My Groups', phase: 'Phase 3' },
  { to: '/accounts', label: 'Financial Accounts', phase: 'Phase 4' },
  { to: '/transactions', label: 'Transactions', phase: 'Phase 5' },
  { to: '/reconciliation', label: 'Reconciliation', phase: 'Phase 8' },
  { to: '/reports', label: 'Reports', phase: 'Phase 9' },
];

export function AppShell({ children }: AppShellProps) {
  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Primary navigation">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            PP
          </div>
          <div>
            <div className="brand-title">Pesa-plan</div>
            <div className="brand-subtitle">Accountability Platform</div>
          </div>
        </div>

        <nav className="nav-list">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            >
              <span>{item.label}</span>
              <span className="nav-phase">{item.phase}</span>
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="badge-neutral">Non-Custodial Ledger</div>
          <p className="sidebar-note">Default: KES · Africa/Nairobi</p>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div>
            <h1 className="topbar-title">Platform Foundation</h1>
            <p className="topbar-subtitle">
              Phase 1 Monorepo, Double-Entry Schema &amp; Service Readiness
            </p>
          </div>
          <div className="topbar-meta">
            <span className="pill">v0.1.0</span>
          </div>
        </header>

        <main className="content">{children}</main>
      </div>
    </div>
  );
}
