import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { groupsApi, invitationsApi, usersApi } from '../services/apiClient';
import type { GroupInvitation } from '../types/api';

export function GroupsPage() {
  const { groups, activeGroup, refreshGroups, switchGroup } = useAuth();

  const [invitations, setInvitations] = useState<GroupInvitation[]>([]);
  const [invLoading, setInvLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [currency, setCurrency] = useState('KES');
  const [country, setCountry] = useState('KE');
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);

  const [inviteCode, setInviteCode] = useState('');
  const [joinMessage, setJoinMessage] = useState('');
  const [requestingJoin, setRequestingJoin] = useState(false);

  async function loadInvitations() {
    setInvLoading(true);
    try {
      const list = await usersApi.getMyInvitations();
      setInvitations(list);
    } catch {
      // ignore non-critical load error
    } finally {
      setInvLoading(false);
    }
  }

  useEffect(() => {
    void loadInvitations();
  }, []);

  async function handleCreateGroup(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setFeedback(null);

    if (name.trim().length < 2) {
      setError('Group name must be at least 2 characters.');
      return;
    }

    setCreating(true);
    try {
      const created = await groupsApi.createGroup({
        name: name.trim(),
        category: category.trim() || undefined,
        currency: currency.trim() || 'KES',
        country: country.trim() || 'KE',
        description: description.trim() || undefined,
      });
      await refreshGroups(created.id);
      setName('');
      setCategory('');
      setDescription('');
      setShowCreateForm(false);
      setFeedback(`Group "${created.name}" created. You are assigned as Group Owner.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create group.');
    } finally {
      setCreating(false);
    }
  }

  async function handleAcceptInvitation(invitationId: string) {
    setError(null);
    setFeedback(null);
    try {
      const result = await invitationsApi.accept(invitationId);
      await Promise.all([refreshGroups(result.groupId), loadInvitations()]);
      setFeedback('Invitation accepted. Group added to your workspace.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to accept invitation.');
    }
  }

  async function handleRejectInvitation(invitationId: string) {
    setError(null);
    setFeedback(null);
    try {
      await invitationsApi.reject(invitationId);
      await loadInvitations();
      setFeedback('Invitation declined.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reject invitation.');
    }
  }

  async function handleJoinByCode(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setFeedback(null);
    if (!inviteCode.trim()) {
      setError('Please enter an invitation code.');
      return;
    }

    setRequestingJoin(true);
    try {
      await groupsApi.requestJoinByCode(inviteCode.trim(), joinMessage.trim() || undefined);
      setInviteCode('');
      setJoinMessage('');
      setFeedback('Membership request submitted for group administrator review.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit membership request.');
    } finally {
      setRequestingJoin(false);
    }
  }

  return (
    <div className="stack">
      {feedback && <div className="status-banner status-success">{feedback}</div>}
      {error && (
        <div className="status-banner status-error" role="alert">
          {error}
        </div>
      )}

      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">My Groups</h2>
            <p className="card-subtitle">
              Select a group to switch context or open its member and role management workspace.
            </p>
          </div>
          <button
            type="button"
            className="btn"
            onClick={() => setShowCreateForm((prev) => !prev)}
          >
            {showCreateForm ? 'Cancel' : 'Create Group'}
          </button>
        </div>

        {showCreateForm && (
          <form className="form-stack subcard" onSubmit={handleCreateGroup}>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="grp-name">Group name</label>
                <input
                  id="grp-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Umoja Welfare Association"
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="grp-category">Category</label>
                <input
                  id="grp-category"
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="Welfare / Chama / Fundraising"
                />
              </div>
              <div className="field">
                <label htmlFor="grp-currency">Default currency</label>
                <input
                  id="grp-currency"
                  type="text"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  maxLength={8}
                />
              </div>
              <div className="field">
                <label htmlFor="grp-country">Country code</label>
                <input
                  id="grp-country"
                  type="text"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  maxLength={8}
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="grp-desc">Description</label>
              <textarea
                id="grp-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Purpose and governance overview"
              />
            </div>
            <div>
              <button type="submit" className="btn" disabled={creating}>
                {creating ? 'Creating…' : 'Save Group'}
              </button>
            </div>
          </form>
        )}

        {groups.length === 0 ? (
          <p className="card-subtitle">
            You are not a member of any group yet. Create a group above or accept an invitation.
          </p>
        ) : (
          <div className="group-cards">
            {groups.map((group) => {
              const isActive = activeGroup?.id === group.id;
              return (
                <article key={group.id} className={`group-card${isActive ? ' active-group' : ''}`}>
                  <div className="group-card-head">
                    <div>
                      <h3 className="group-card-title">{group.name}</h3>
                      <p className="card-subtitle">
                        {group.category || 'General'} · {group.currency} · {group.memberCount}{' '}
                        member{group.memberCount === 1 ? '' : 's'}
                      </p>
                    </div>
                    <span className="pill">{group.currentUserRole.name}</span>
                  </div>
                  {group.description && <p className="body-copy">{group.description}</p>}
                  <div className="action-row">
                    {!isActive ? (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void switchGroup(group.id)}
                      >
                        Switch Active
                      </button>
                    ) : (
                      <span className="badge-active">Active Group</span>
                    )}
                    <Link to={`/groups/${group.id}`} className="btn btn-sm">
                      Manage / Details
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="card">
        <h2 className="card-title">Pending Invitations</h2>
        <p className="card-subtitle">Invitations sent to your email address or phone number.</p>

        {invLoading ? (
          <p className="status-banner status-loading">Checking invitations…</p>
        ) : invitations.length === 0 ? (
          <p className="card-subtitle">No pending invitations.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Group</th>
                  <th>Assigned Role</th>
                  <th>Invited By</th>
                  <th>Expires</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {invitations.map((inv) => (
                  <tr key={inv.id}>
                    <td>{inv.group?.name ?? inv.groupId}</td>
                    <td>
                      <span className="pill">{inv.role.name}</span>
                    </td>
                    <td>{inv.invitedBy?.fullName ?? '—'}</td>
                    <td>{new Date(inv.expiresAt).toLocaleDateString()}</td>
                    <td>
                      <div className="action-row">
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => void handleAcceptInvitation(inv.id)}
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => void handleRejectInvitation(inv.id)}
                        >
                          Decline
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h2 className="card-title">Request to Join with Invitation Code</h2>
        <p className="card-subtitle">
          Enter a group invitation code to submit a membership request for administrator approval.
        </p>
        <form className="form-stack" onSubmit={handleJoinByCode}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="join-code">Invitation code</label>
              <input
                id="join-code"
                type="text"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder="PP-XXXX-XXXX"
              />
            </div>
            <div className="field">
              <label htmlFor="join-msg">Message (optional)</label>
              <input
                id="join-msg"
                type="text"
                value={joinMessage}
                onChange={(e) => setJoinMessage(e.target.value)}
                placeholder="Note to group administrator"
              />
            </div>
          </div>
          <div>
            <button type="submit" className="btn btn-secondary" disabled={requestingJoin}>
              {requestingJoin ? 'Submitting…' : 'Submit Join Request'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
