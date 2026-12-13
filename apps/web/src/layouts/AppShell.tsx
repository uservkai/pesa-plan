import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { CloseIcon, MenuIcon } from '../components/public/PublicIcons';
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
  const location = useLocation();
  const [unreadCount, setUnreadCount] = useState(0);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMobileNavOpen(false);
      }
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileNavOpen]);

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
      {mobileNavOpen && (
        <div
          className="mobile-nav-backdrop"
          aria-hidden="true"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      <aside
        id="app-sidebar-nav"
        className={`sidebar${mobileNavOpen ? ' is-open' : ''}`}
        aria-label="Primary navigation"
      >
        <div className="sidebar-head">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              PP
            </div>
            <div>
              <div className="brand-title">Pesa-plan</div>
              <div className="brand-subtitle">Accountability Platform</div>
            </div>
          </div>
          <button
            type="button"
            className="mobile-nav-close"
            aria-label="Close navigation menu"
            onClick={() => setMobileNavOpen(false)}
          >
            <CloseIcon className="mobile-nav-icon" />
          </button>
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
            <div className="topbar-brand-mark" aria-hidden="true">
              PP
            </div>
            <div className="topbar-title-wrap">
              <h1 className="topbar-title">
                {activeGroup ? activeGroup.name : 'Pesa-plan Workspace'}
              </h1>
              <p className="topbar-subtitle">
                {activeGroup
                  ? `Active role: ${activeGroup.currentUserRole.name} · ${activeGroup.currency}`
                  : 'Select or create a group to begin'}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm mobile-nav-toggle"
              aria-expanded={mobileNavOpen}
              aria-controls="app-sidebar-nav"
              aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
              onClick={() => setMobileNavOpen((prev) => !prev)}
            >
              {mobileNavOpen ? (
                <CloseIcon className="mobile-nav-icon" />
              ) : (
                <MenuIcon className="mobile-nav-icon" />
              )}
              <span>Menu</span>
            </button>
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

        <footer className="app-footer" aria-label="Application footer">
          <span className="app-footer-copy">© 2026 Pesa-plan</span>
          <nav className="app-footer-links" aria-label="Legal and support">
            <Link to="/privacy-policy">Privacy Policy</Link>
            <Link to="/terms">Terms of Service</Link>
            <Link to="/contact">Help / Contact</Link>
          </nav>
        </footer>
      </div>
    </div>
  );
}
