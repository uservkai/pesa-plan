import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  accountsApi,
  fetchApiHealth,
  notificationsApi,
  usersApi,
  type HealthResponse,
} from '../services/apiClient';
import type { FinancialAccountSummary, GroupInvitation, NotificationItem } from '../types/api';

export function DashboardPage() {
  const { user, groups, activeGroup } = useAuth();
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [invitations, setInvitations] = useState<GroupInvitation[]>([]);
  const [accounts, setAccounts] = useState<FinancialAccountSummary[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loadingAccounts, setLoadingAccounts] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetchApiHealth(controller.signal)
      .then(setHealth)
      .catch(() => {
        // Non-blocking readiness indicator
      });
    usersApi
      .getMyInvitations()
      .then(setInvitations)
      .catch(() => {
        // Ignore if unauthenticated
      });
    notificationsApi
      .list({ limit: 5 })
      .then((res) => {
        setNotifications(res.items);
        setUnreadCount(res.unreadCount);
      })
      .catch(() => {
        // Non-blocking notification summary
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!activeGroup) {
      setAccounts([]);
      return;
    }
    let cancelled = false;
    setLoadingAccounts(true);
    accountsApi
      .listByGroup(activeGroup.id)
      .then((list) => {
        if (!cancelled) setAccounts(list);
      })
      .catch(() => {
        if (!cancelled) setAccounts([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingAccounts(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeGroup]);

  return (
    <div className="stack">
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Welcome back, {user?.fullName}</h2>
            <p className="card-subtitle">
              Signed in as {user?.email} · Timezone: {user?.timezone}
            </p>
          </div>
          <Link to="/profile" className="btn btn-secondary">
            Manage Profile
          </Link>
        </div>

        <dl className="metrics-grid">
          <div className="metric">
            <dt>My Groups</dt>
            <dd>{groups.length}</dd>
          </div>
          <div className="metric">
            <dt>Active Group</dt>
            <dd>{activeGroup ? activeGroup.name : 'None selected'}</dd>
          </div>
          <div className="metric">
            <dt>Current Role</dt>
            <dd>{activeGroup ? activeGroup.currentUserRole.name : '—'}</dd>
          </div>
          <div className="metric">
            <dt>Pending Invitations</dt>
            <dd>{invitations.length}</dd>
          </div>
          <div className="metric">
            <dt>Unread Notifications</dt>
            <dd>{unreadCount}</dd>
          </div>
        </dl>
      </section>

      {activeGroup ? (
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">{activeGroup.name} — Financial Accounts</h2>
              <p className="card-subtitle">
                {activeGroup.category || 'Group'} · {activeGroup.currency} ·{' '}
                {activeGroup.memberCount} active member{activeGroup.memberCount === 1 ? '' : 's'}
              </p>
            </div>
            <div className="action-row">
              <Link to={`/groups/${activeGroup.id}`} className="btn btn-secondary btn-sm">
                Group Workspace
              </Link>
              <Link to="/accounts" className="btn btn-sm">
                Manage Accounts
              </Link>
            </div>
          </div>
          {activeGroup.description && <p className="body-copy">{activeGroup.description}</p>}

          {loadingAccounts ? (
            <p className="status-banner status-loading" style={{ marginTop: '0.75rem' }}>
              Loading financial accounts…
            </p>
          ) : accounts.length === 0 ? (
            <p className="card-subtitle" style={{ marginTop: '0.75rem' }}>
              No accessible financial accounts in this group yet.
            </p>
          ) : (
            <div className="group-cards" style={{ marginTop: '0.75rem' }}>
              {accounts.map((acct) => (
                <article key={acct.id} className="group-card">
                  <div className="group-card-top">
                    <div>
                      <h3 className="group-card-title">{acct.name}</h3>
                      <p className="card-subtitle">
                        {acct.accountType.replace(/_/g, ' ')} · {acct.status}
                      </p>
                    </div>
                    <span className="pill">
                      {acct.currency} {acct.recordedBalance}
                    </span>
                  </div>
                  <div className="group-card-footer">
                    <span className="card-subtitle">
                      {acct.postedTransactionCount} posted tx · {acct.memberCount} members
                    </span>
                    <Link to={`/accounts/${acct.id}`} className="btn btn-secondary btn-sm">
                      Open
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : (
        <section className="card">
          <h2 className="card-title">Get Started with a Group</h2>
          <p className="body-copy">
            You do not belong to any active groups yet. Create a new group or accept a pending
            invitation to begin.
          </p>
          <div style={{ marginTop: '1rem' }}>
            <Link to="/groups" className="btn">
              Go to My Groups
            </Link>
          </div>
        </section>
      )}

      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Recent Notifications</h2>
            <p className="card-subtitle">Latest group, approval, and financial activity alerts.</p>
          </div>
          <Link to="/notifications" className="btn btn-secondary btn-sm">
            View All
          </Link>
        </div>
        {notifications.length === 0 ? (
          <p className="card-subtitle">No notifications yet.</p>
        ) : (
          <ul className="checklist">
            {notifications.map((n) => (
              <li key={n.id}>
                <strong>{n.title}</strong>
                {!n.isRead && (
                  <span className="pill" style={{ marginLeft: '0.4rem' }}>
                    UNREAD
                  </span>
                )}
                <div className="card-subtitle">
                  {n.message} · {new Date(n.createdAt).toLocaleString()}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {health && (
        <section className="card">
          <h2 className="card-title">Platform Readiness</h2>
          <p className="card-subtitle">
            API: <strong>{health.status.toUpperCase()}</strong> · Database:{' '}
            <strong>{health.database.toUpperCase()}</strong> · Default Currency:{' '}
            <strong>{health.defaultCurrency}</strong>
          </p>
        </section>
      )}
    </div>
  );
}
