import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

interface AppShellProps {
  children: ReactNode;
}

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', phase: '' },
  { to: '/groups', label: 'My Groups', phase: '' },
  { to: '/profile', label: 'My Profile', phase: '' },
  { to: '/accounts', label: 'Financial Accounts', phase: 'Phase 4' },
  { to: '/transactions', label: 'Transactions', phase: 'Phase 5' },
  { to: '/reconciliation', label: 'Reconciliation', phase: 'Phase 8' },
  { to: '/reports', label: 'Reports', phase: 'Phase 9' },
];

export function AppShell({ children }: AppShellProps) {
  const { user, groups, activeGroup, switchGroup, logout } = useAuth();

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
              {item.phase && <span className="nav-phase">{item.phase}</span>}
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
            <h1 className="topbar-title">
              {activeGroup ? activeGroup.name : 'Pesa-plan Workspace'}
            </h1>
            <p className="topbar-subtitle">
              {activeGroup
                ? `Active role: ${activeGroup.currentUserRole.name} · ${activeGroup.currency}`
                : 'Select or create a group to begin'}
            </p>
          </div>

          <div className="topbar-meta">
            {groups.length > 0 && (
              <label className="group-switcher">
                <span className="sr-only">Switch active group</span>
                <select
                  aria-label="Switch active group"
                  value={activeGroup?.id ?? ''}
                  onChange={(e) => {
                    if (e.target.value) {
                      void switchGroup(e.target.value);
                    }
                  }}
                >
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.currentUserRole.name})
                    </option>
                  ))}
                </select>
              </label>
            )}
            {user && <span className="pill">{user.fullName}</span>}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void logout()}>
              Log Out
            </button>
          </div>
        </header>

        <main className="content">{children}</main>
      </div>
    </div>
  );
}
