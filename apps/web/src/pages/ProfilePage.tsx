import { useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import { authApi, usersApi } from '../services/apiClient';
import type { UserSessionInfo } from '../types/api';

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
    </div>
  );
}
