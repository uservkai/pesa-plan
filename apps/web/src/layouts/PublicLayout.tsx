import { useState, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { CloseIcon, MenuIcon } from '../components/public/PublicIcons';
import { useAuth } from '../context/AuthContext';

interface PublicLayoutProps {
  children: ReactNode;
}

const PUBLIC_NAV_LINKS = [
  { to: '/', label: 'Home', end: true },
  { to: '/about', label: 'About' },
  { to: '/features', label: 'Features' },
  { to: '/how-it-works', label: 'How it works' },
  { to: '/faq', label: 'FAQ' },
];

export function PublicLayout({ children }: PublicLayoutProps) {
  const { user } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  function closeMenu() {
    setMobileMenuOpen(false);
  }

  return (
    <div className="public-shell">
      <header className="pub-header">
        <div className="pub-container pub-header-inner">
          <Link to="/" className="pub-brand" onClick={closeMenu}>
            <span className="pub-brand-mark" aria-hidden="true">
              PP
            </span>
            <span className="pub-brand-text">
              <span className="pub-brand-name">Pesa-plan</span>
              <span className="pub-brand-tag">Accountability Platform</span>
            </span>
          </Link>

          <nav className="pub-nav" aria-label="Public navigation">
            {PUBLIC_NAV_LINKS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => `pub-nav-link${isActive ? ' is-active' : ''}`}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="pub-header-actions">
            {user ? (
              <Link to="/dashboard" className="pub-btn pub-btn-primary">
                Go to Dashboard
              </Link>
            ) : (
              <>
                <Link to="/login" className="pub-btn pub-btn-ghost">
                  Sign in
                </Link>
                <Link to="/register" className="pub-btn pub-btn-primary">
                  Create account
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            className="pub-mobile-toggle"
            aria-expanded={mobileMenuOpen}
            aria-controls="pub-mobile-menu"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            onClick={() => setMobileMenuOpen((prev) => !prev)}
          >
            {mobileMenuOpen ? (
              <CloseIcon className="pub-toggle-icon" />
            ) : (
              <MenuIcon className="pub-toggle-icon" />
            )}
          </button>
        </div>

        {mobileMenuOpen && (
          <div id="pub-mobile-menu" className="pub-mobile-drawer">
            <div className="pub-container">
              <nav className="pub-mobile-nav" aria-label="Mobile navigation">
                {PUBLIC_NAV_LINKS.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) => `pub-mobile-link${isActive ? ' is-active' : ''}`}
                    onClick={closeMenu}
                  >
                    {item.label}
                  </NavLink>
                ))}
              </nav>
              <div className="pub-mobile-actions">
                {user ? (
                  <Link
                    to="/dashboard"
                    className="pub-btn pub-btn-primary pub-btn-full"
                    onClick={closeMenu}
                  >
                    Go to Dashboard
                  </Link>
                ) : (
                  <>
                    <Link
                      to="/login"
                      className="pub-btn pub-btn-outline pub-btn-full"
                      onClick={closeMenu}
                    >
                      Sign in
                    </Link>
                    <Link
                      to="/register"
                      className="pub-btn pub-btn-primary pub-btn-full"
                      onClick={closeMenu}
                    >
                      Create account
                    </Link>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </header>

      <main className="pub-main">{children}</main>

      <footer className="pub-footer">
        <div className="pub-container pub-footer-grid">
          <div className="pub-footer-brand">
            <Link to="/" className="pub-brand">
              <span className="pub-brand-mark" aria-hidden="true">
                PP
              </span>
              <span className="pub-brand-text">
                <span className="pub-brand-name">Pesa-plan</span>
                <span className="pub-brand-tag">Non-Custodial Ledger Platform</span>
              </span>
            </Link>
            <p className="pub-footer-desc">
              Group financial management, double-entry record keeping, approvals and statement
              reconciliation for savings groups, chamas, investment groups and cooperatives.
            </p>
          </div>

          <div className="pub-footer-col">
            <h3 className="pub-footer-heading">Platform</h3>
            <ul className="pub-footer-links">
              <li>
                <Link to="/about">About</Link>
              </li>
              <li>
                <Link to="/features">Features</Link>
              </li>
              <li>
                <Link to="/how-it-works">How it works</Link>
              </li>
              <li>
                <Link to="/faq">FAQ</Link>
              </li>
            </ul>
          </div>

          <div className="pub-footer-col">
            <h3 className="pub-footer-heading">Governance &amp; Accountability</h3>
            <ul className="pub-footer-links">
              <li>Non-custodial record keeping</li>
              <li>Double-entry accounting</li>
              <li>Role-based permissions</li>
              <li>Immutable audit trails</li>
            </ul>
          </div>

          <div className="pub-footer-col">
            <h3 className="pub-footer-heading">Support &amp; Legal</h3>
            <ul className="pub-footer-links">
              <li>
                <Link to="/contact">Contact</Link>
              </li>
              <li>
                <Link to="/privacy-policy">Privacy Policy</Link>
              </li>
              <li>
                <Link to="/terms">Terms</Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="pub-container pub-footer-bottom">
          <p>© 2026 Pesa-plan.</p>
          <p className="pub-footer-note">
            Non-custodial group financial software · Default currency KES · Africa/Nairobi
          </p>
        </div>
      </footer>
    </div>
  );
}
