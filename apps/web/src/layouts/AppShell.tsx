import { useEffect, useState, type ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { notificationsApi } from '../services/apiClient';

interface AppShellProps {
  children: ReactNode;
}

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard' },
  { to: '/groups', label: 'My Groups' },
  { to: '/accounts', label: 'Financial Accounts' },
  { to: '/transactions', label: 'Transactions' },
  { to: '/reconciliation', label: 'Reconciliation' },
  { to: '/reports', label: 'Reports' },
  { to: '/notifications', label: 'Notifications' },
  { to: '/profile', label: 'My Profile' },
];

export function AppShell({ children }: AppShellProps) {
  const { user, groups, activeGroup, switchGroup, logout } = useAuth();
  const [unreadCount, setUnreadCount] = useState(0);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    notificationsApi
      .getUnreadCount()
      .then((res) => {
        if (!cancelled) setUnreadCount(res.unreadCount);
      })
      .catch(() => {
        // Non-blocking badge fetch
      });
    return () => {
      cancelled = true;
    };
  }, [user, activeGroup?.id]);

  return (
    <div className="app-shell">
      <aside
        className={`sidebar${mobileNavOpen ? ' is-open' : ''}`}
        aria-label="Primary navigation"
      >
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
              end={item.to === '/dashboard'}
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
              onClick={() => setMobileNavOpen(false)}
            >
              <span>{item.label}</span>
              {item.to === '/notifications' && unreadCount > 0 && (
                <span className="nav-phase" aria-label={`${unreadCount} unread notifications`}>
                  {unreadCount}
                </span>
              )}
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
          <div className="topbar-heading-row">
            <button
              type="button"
              className="btn btn-secondary btn-sm mobile-nav-toggle"
              aria-expanded={mobileNavOpen}
              aria-label="Toggle navigation menu"
              onClick={() => setMobileNavOpen((prev) => !prev)}
            >
              {mobileNavOpen ? 'Close Menu' : 'Menu'}
            </button>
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
