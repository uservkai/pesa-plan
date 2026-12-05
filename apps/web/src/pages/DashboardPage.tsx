import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { fetchApiHealth, usersApi, type HealthResponse } from '../services/apiClient';
import type { GroupInvitation } from '../types/api';

export function DashboardPage() {
  const { user, groups, activeGroup } = useAuth();
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [invitations, setInvitations] = useState<GroupInvitation[]>([]);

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
    return () => controller.abort();
  }, []);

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
        </dl>
      </section>

      {activeGroup ? (
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">{activeGroup.name}</h2>
              <p className="card-subtitle">
                {activeGroup.category || 'Group'} · {activeGroup.currency} ·{' '}
                {activeGroup.memberCount} active member{activeGroup.memberCount === 1 ? '' : 's'}
              </p>
            </div>
            <Link to={`/groups/${activeGroup.id}`} className="btn">
              Open Group Workspace
            </Link>
          </div>
          {activeGroup.description && <p className="body-copy">{activeGroup.description}</p>}
          <p className="card-subtitle" style={{ marginTop: '0.75rem' }}>
            Financial account creation, double-entry ledger posting, and reconciliation will be
            connected in Phases 4–8.
          </p>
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
