import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { PasswordInput } from '../components/PasswordInput';
import { useAuth } from '../context/AuthContext';
import { authApi, usersApi } from '../services/apiClient';
import type { AccountDeletionRequestResult, UserSessionInfo } from '../types/api';

export function ProfilePage() {
  const { user, refreshUser, logoutAll } = useAuth();

  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [timezone, setTimezone] = useState(user?.timezone ?? 'Africa/Nairobi');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [profileErr, setProfileErr] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwdSaving, setPwdSaving] = useState(false);
  const [pwdMsg, setPwdMsg] = useState<string | null>(null);
  const [pwdErr, setPwdErr] = useState<string | null>(null);

  const [sessions, setSessions] = useState<UserSessionInfo[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionErr, setSessionErr] = useState<string | null>(null);

  const [showDeletionForm, setShowDeletionForm] = useState(false);
  const [delPassword, setDelPassword] = useState('');
  const [delConfirmation, setDelConfirmation] = useState('');
  const [delAcknowledge, setDelAcknowledge] = useState(false);
  const [delSubmitting, setDelSubmitting] = useState(false);
  const [delErr, setDelErr] = useState<string | null>(null);
  const [delPending, setDelPending] = useState<AccountDeletionRequestResult | null>(null);

  const [cancelPassword, setCancelPassword] = useState('');
  const [cancelSubmitting, setCancelSubmitting] = useState(false);
  const [cancelErr, setCancelErr] = useState<string | null>(null);
  const [cancelMsg, setCancelMsg] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setFullName(user.fullName);
      setPhone(user.phone ?? '');
      setTimezone(user.timezone);
    }
  }, [user]);

  async function loadSessions() {
    setSessionsLoading(true);
    setSessionErr(null);
    try {
      const list = await authApi.listSessions();
      setSessions(list);
    } catch (err) {
      setSessionErr(err instanceof Error ? err.message : 'Unable to load active sessions.');
    } finally {
      setSessionsLoading(false);
    }
  }

  useEffect(() => {
    void loadSessions();
  }, []);

  async function handleProfileSubmit(event: FormEvent) {
    event.preventDefault();
    setProfileMsg(null);
    setProfileErr(null);

    if (fullName.trim().length < 2) {
      setProfileErr('Full name must be at least 2 characters.');
      return;
    }

    setProfileSaving(true);
    try {
      await usersApi.updateMe({
        fullName: fullName.trim(),
        phone: phone.trim() ? phone.trim() : null,
        timezone: timezone.trim() || 'Africa/Nairobi',
      });
      await refreshUser();
      setProfileMsg('Profile updated successfully.');
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setProfileSaving(false);
    }
  }

  async function handlePasswordSubmit(event: FormEvent) {
    event.preventDefault();
    setPwdMsg(null);
    setPwdErr(null);

    if (!currentPassword || newPassword.length < 8) {
      setPwdErr('Enter your current password and a new password of at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdErr('New passwords do not match.');
      return;
    }

    setPwdSaving(true);
    try {
      const res = await authApi.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwdMsg(res.message);
      await loadSessions();
    } catch (err) {
      setPwdErr(err instanceof Error ? err.message : 'Failed to change password.');
    } finally {
      setPwdSaving(false);
    }
  }

  async function handleRevokeSession(sessionId: string) {
    try {
      await authApi.revokeSession(sessionId);
      await loadSessions();
    } catch (err) {
      setSessionErr(err instanceof Error ? err.message : 'Failed to revoke session.');
    }
  }

  return (
    <div className="stack">
      <section className="card">
        <h2 className="card-title">Personal Profile</h2>
        <p className="card-subtitle">Email: {user?.email}</p>

        {profileMsg && <div className="status-banner status-success">{profileMsg}</div>}
        {profileErr && (
          <div className="status-banner status-error" role="alert">
            {profileErr}
          </div>
        )}

        <form className="form-stack" onSubmit={handleProfileSubmit}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="profile-name">Full name</label>
              <input
                id="profile-name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="profile-phone">Phone number</label>
              <input
                id="profile-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+254712345678"
              />
            </div>

            <div className="field">
              <label htmlFor="profile-timezone">Timezone</label>
              <input
                id="profile-timezone"
                type="text"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
              />
            </div>
          </div>

          <div>
            <button type="submit" className="btn" disabled={profileSaving}>
              {profileSaving ? 'Saving…' : 'Save Profile'}
            </button>
          </div>
        </form>
      </section>

      <section className="card">
        <h2 className="card-title">Change Password</h2>
        <p className="card-subtitle">
          Updating your password automatically revokes all other active sessions.
        </p>

        {pwdMsg && <div className="status-banner status-success">{pwdMsg}</div>}
        {pwdErr && (
          <div className="status-banner status-error" role="alert">
            {pwdErr}
          </div>
        )}

        <form className="form-stack" onSubmit={handlePasswordSubmit}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="pwd-current">Current password</label>
              <input
                id="pwd-current"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="pwd-new">New password</label>
              <input
                id="pwd-new"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="pwd-confirm">Confirm new password</label>
              <input
                id="pwd-confirm"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </div>
          </div>

          <div>
            <button type="submit" className="btn" disabled={pwdSaving}>
              {pwdSaving ? 'Updating…' : 'Update Password'}
            </button>
          </div>
        </form>
      </section>

      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Active Sessions</h2>
            <p className="card-subtitle">Manage devices currently signed in to your account.</p>
          </div>
          <button type="button" className="btn btn-danger" onClick={() => void logoutAll()}>
            Log Out All Devices
          </button>
        </div>

        {sessionErr && (
          <div className="status-banner status-error" role="alert">
            {sessionErr}
          </div>
        )}

        {sessionsLoading ? (
          <p className="status-banner status-loading">Loading sessions…</p>
        ) : sessions.length === 0 ? (
          <p className="card-subtitle">No active sessions found.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Device / User Agent</th>
                  <th>IP Address</th>
                  <th>Started</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td>
                      {s.userAgent || 'Unknown client'}{' '}
                      {s.isCurrent && <span className="pill">Current</span>}
                    </td>
                    <td>{s.ipAddress || '—'}</td>
                    <td>{new Date(s.createdAt).toLocaleString()}</td>
                    <td>
                      {!s.isCurrent ? (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => void handleRevokeSession(s.id)}
                        >
                          Revoke
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card card-danger" aria-labelledby="account-deletion-heading">
        <div className="card-header">
          <div>
            <h2 id="account-deletion-heading" className="card-title">
              Account Deletion
            </h2>
            <p className="card-subtitle">
              Request permanent account deactivation and personal data anonymisation after a 90-day
              grace period.
            </p>
          </div>
        </div>

        <div className="deletion-warning-box" role="note" aria-label="Account deletion consequences">
          <p className="deletion-warning-title">Important: Read Before Requesting Deletion</p>
          <p>
            Deleting your account will disable your access to Pesa-plan. You may lose access to your
            groups, financial dashboards, transaction history and other account features.
          </p>
          <p>
            Your eligible personal information will be scheduled for deletion or anonymisation after
            a 90-day grace period. Financial ledger entries, audit trails and records that must be
            retained for legal, accounting or group-accountability purposes may remain in the
            system. Data held in backups or third-party storage may persist until the applicable
            retention periods expire.
          </p>
          <p>You can cancel your deletion request during the 90-day grace period.</p>
        </div>

        {cancelMsg && (
          <div className="status-banner status-success" role="status">
            <p style={{ margin: 0 }}>{cancelMsg}</p>
            <p style={{ margin: '0.5rem 0 0' }}>
              Your prior sessions remain revoked for security.{' '}
              <Link to="/login">Sign in again</Link> to continue using your account.
            </p>
          </div>
        )}

        {delPending ? (
          <div className="subcard">
            <div className="status-banner status-warn" role="status">
              <strong>Account access disabled — Deletion scheduled.</strong> All active sessions
              have been revoked.
            </div>
            <dl className="metrics-grid" style={{ marginTop: '0.9rem' }}>
              <div className="metric">
                <dt>Scheduled Deletion Date</dt>
                <dd>{new Date(delPending.deletionScheduledFor).toLocaleString()}</dd>
              </div>
              <div className="metric">
                <dt>Cancellation Deadline</dt>
                <dd>{new Date(delPending.cancellationDeadline).toLocaleString()}</dd>
              </div>
            </dl>

            <form
              className="form-stack"
              onSubmit={async (event) => {
                event.preventDefault();
                setCancelErr(null);
                setCancelMsg(null);
                if (!user?.email || !cancelPassword) {
                  setCancelErr('Enter your account password to cancel the deletion request.');
                  return;
                }
                setCancelSubmitting(true);
                try {
                  const res = await usersApi.cancelDeletion({
                    email: user.email,
                    password: cancelPassword,
                  });
                  setDelPending(null);
                  setShowDeletionForm(false);
                  setCancelPassword('');
                  setCancelMsg(res.message);
                } catch (err) {
                  setCancelErr(
                    err instanceof Error ? err.message : 'Unable to cancel deletion request.',
                  );
                } finally {
                  setCancelSubmitting(false);
                }
              }}
            >
              <h3 className="card-title" style={{ fontSize: '0.98rem' }}>
                Cancel Deletion Request
              </h3>
              <p className="card-subtitle">
                Changed your mind? Enter your password to cancel the pending deletion before the
                deadline. You will need to sign in again after cancelling.
              </p>

              {cancelErr && (
                <div className="status-banner status-error" role="alert">
                  {cancelErr}
                </div>
              )}

              <div className="field">
                <label htmlFor="cancel-del-password">Account password</label>
                <PasswordInput
                  id="cancel-del-password"
                  value={cancelPassword}
                  onChange={(e) => setCancelPassword(e.target.value)}
                  placeholder="Enter your password"
                  required
                />
              </div>

              <div className="action-row">
                <button type="submit" className="btn" disabled={cancelSubmitting}>
                  {cancelSubmitting ? 'Cancelling…' : 'Cancel Deletion Request'}
                </button>
              </div>
            </form>
          </div>
        ) : !cancelMsg && !showDeletionForm ? (
          <div className="action-row">
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                setDelErr(null);
                setShowDeletionForm(true);
              }}
            >
              Request Account Deletion
            </button>
          </div>
        ) : !cancelMsg ? (
          <form
            className="form-stack"
            onSubmit={async (event) => {
              event.preventDefault();
              setDelErr(null);

              if (!delPassword) {
                setDelErr('Please enter your current password.');
                return;
              }
              if (delConfirmation.trim().toUpperCase() !== 'DELETE MY ACCOUNT') {
                setDelErr('Please type DELETE MY ACCOUNT to confirm.');
                return;
              }
              if (!delAcknowledge) {
                setDelErr(
                  'Please confirm that you understand your account access will be disabled.',
                );
                return;
              }

              setDelSubmitting(true);
              try {
                const res = await usersApi.requestDeletion({
                  currentPassword: delPassword,
                  confirmationText: delConfirmation.trim(),
                });
                setDelPending(res);
                setDelPassword('');
                setDelConfirmation('');
                setDelAcknowledge(false);
                setSessions([]);
              } catch (err) {
                setDelErr(
                  err instanceof Error ? err.message : 'Failed to submit account deletion request.',
                );
              } finally {
                setDelSubmitting(false);
              }
            }}
          >
            {delErr && (
              <div className="status-banner status-error" role="alert">
                {delErr}
              </div>
            )}

            <div className="form-grid">
              <div className="field">
                <label htmlFor="del-current-password">Current password</label>
                <PasswordInput
                  id="del-current-password"
                  value={delPassword}
                  onChange={(e) => setDelPassword(e.target.value)}
                  placeholder="Enter your current password"
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="del-confirmation-text">
                  Type <code>DELETE MY ACCOUNT</code> to confirm
                </label>
                <input
                  id="del-confirmation-text"
                  type="text"
                  value={delConfirmation}
                  onChange={(e) => setDelConfirmation(e.target.value)}
                  placeholder="DELETE MY ACCOUNT"
                  required
                />
              </div>
            </div>

            <label
              htmlFor="del-acknowledge"
              style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', fontSize: '0.9rem' }}
            >
              <input
                id="del-acknowledge"
                type="checkbox"
                checked={delAcknowledge}
                onChange={(e) => setDelAcknowledge(e.target.checked)}
                style={{ marginTop: '0.2rem' }}
              />
              <span>
                I understand that my account access will be disabled immediately, active sessions
                will be revoked, and eligible personal data will be scheduled for deletion or
                anonymisation after 90 days.
              </span>
            </label>

            <div className="action-row">
              <button type="submit" className="btn btn-danger" disabled={delSubmitting}>
                {delSubmitting ? 'Submitting Request…' : 'Confirm Account Deletion'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={delSubmitting}
                onClick={() => {
                  setShowDeletionForm(false);
                  setDelErr(null);
                }}
              >
                Keep My Account
              </button>
            </div>
          </form>
        ) : null}
      </section>
    </div>
  );
}
