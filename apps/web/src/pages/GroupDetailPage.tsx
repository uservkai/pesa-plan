import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { groupsApi } from '../services/apiClient';
import type {
  GroupInvitation,
  GroupMember,
  GroupSummary,
  MembershipRequestItem,
  OfficialPosition,
  RoleSummary,
} from '../types/api';

const OFFICIAL_POSITION_LABELS: Record<OfficialPosition, string> = {
  CHAIRPERSON: 'Chairperson',
  TREASURER: 'Treasurer',
  SECRETARY: 'Secretary',
  AUDITOR: 'Auditor',
};

export function GroupDetailPage() {
  const { groupId } = useParams<{ groupId: string }>();
  const navigate = useNavigate();
  const { user, refreshGroups } = useAuth();

  const [group, setGroup] = useState<GroupSummary | null>(null);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [roles, setRoles] = useState<RoleSummary[]>([]);
  const [invitations, setInvitations] = useState<GroupInvitation[]>([]);
  const [requests, setRequests] = useState<MembershipRequestItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [savingGroup, setSavingGroup] = useState(false);

  const [inviteEmail, setInviteEmail] = useState('');
  const [invitePhone, setInvitePhone] = useState('');
  const [inviteRole, setInviteRole] = useState('MEMBER');
  const [sendingInvite, setSendingInvite] = useState(false);

  const [transferTargetUserId, setTransferTargetUserId] = useState('');

  const canManageGroup = group?.permissions.includes('MANAGE_GROUP') ?? false;
  const canManageMembers = group?.permissions.includes('MANAGE_MEMBERS') ?? false;
  const canManageRoles = group?.permissions.includes('MANAGE_ROLES') ?? false;
  const isOwner = group?.currentUserRole.code === 'OWNER';

  const loadAll = useCallback(async () => {
    if (!groupId) return;
    setLoading(true);
    setError(null);
    try {
      const [groupData, memberList, roleList] = await Promise.all([
        groupsApi.getGroup(groupId),
        groupsApi.listMembers(groupId),
        groupsApi.listRoles(groupId),
      ]);
      setGroup(groupData);
      setMembers(memberList);
      setRoles(roleList);
      setEditName(groupData.name);
      setEditCategory(groupData.category ?? '');
      setEditDescription(groupData.description ?? '');

      if (groupData.permissions.includes('MANAGE_MEMBERS')) {
        const [invList, reqList] = await Promise.all([
          groupsApi.listInvitations(groupId),
          groupsApi.listRequests(groupId),
        ]);
        setInvitations(invList);
        setRequests(reqList);
      } else {
        setInvitations([]);
        setRequests([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load group details.');
    } finally {
      setLoading(false);
    }
  }, [groupId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleUpdateGroup(event: FormEvent) {
    event.preventDefault();
    if (!groupId) return;
    setError(null);
    setFeedback(null);
    setSavingGroup(true);
    try {
      await groupsApi.updateGroup(groupId, {
        name: editName.trim(),
        category: editCategory.trim() || null,
        description: editDescription.trim() || null,
      });
      await Promise.all([loadAll(), refreshGroups(groupId)]);
      setFeedback('Group details updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update group.');
    } finally {
      setSavingGroup(false);
    }
  }

  async function handleArchiveGroup() {
    if (!groupId) return;
    setError(null);
    setFeedback(null);
    try {
      await groupsApi.archiveGroup(groupId);
      await Promise.all([loadAll(), refreshGroups()]);
      setFeedback('Group archived.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to archive group.');
    }
  }

  async function handleLeaveGroup() {
    if (!groupId) return;
    setError(null);
    setFeedback(null);
    try {
      await groupsApi.leaveGroup(groupId);
      await refreshGroups();
      navigate('/groups', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to leave group.');
    }
  }

  async function handleRoleChange(memberId: string, roleCode: string) {
    if (!groupId) return;
    setError(null);
    setFeedback(null);
    try {
      await groupsApi.changeMemberRole(groupId, memberId, roleCode);
      await Promise.all([loadAll(), refreshGroups(groupId)]);
      setFeedback('Member role updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to change member role.');
    }
  }

  async function handlePositionChange(memberId: string, rawValue: string) {
    if (!groupId) return;
    setError(null);
    setFeedback(null);
    const officialPosition = rawValue ? (rawValue as OfficialPosition) : null;
    try {
      await groupsApi.updateMemberPosition(groupId, memberId, officialPosition);
      await Promise.all([loadAll(), refreshGroups(groupId)]);
      setFeedback('Official position updated without altering ownership or membership.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update official position.');
    }
  }

  async function handleRemoveMember(memberId: string) {
    if (!groupId) return;
    setError(null);
    setFeedback(null);
    try {
      await groupsApi.removeMember(groupId, memberId);
      await Promise.all([loadAll(), refreshGroups(groupId)]);
      setFeedback('Member removed. Historical records remain preserved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove member.');
    }
  }

  async function handleTransferOwnership(event: FormEvent) {
    event.preventDefault();
    if (!groupId || !transferTargetUserId) return;
    setError(null);
    setFeedback(null);
    try {
      await groupsApi.transferOwnership(groupId, transferTargetUserId, 'CHAIRPERSON');
      setTransferTargetUserId('');
      await Promise.all([loadAll(), refreshGroups(groupId)]);
      setFeedback('Group ownership transferred successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to transfer ownership.');
    }
  }

  async function handleSendInvitation(event: FormEvent) {
    event.preventDefault();
    if (!groupId) return;
    setError(null);
    setFeedback(null);

    if (!inviteEmail.trim() && !invitePhone.trim()) {
      setError('Provide an email address or phone number to invite.');
      return;
    }

    setSendingInvite(true);
    try {
      const created = await groupsApi.createInvitation(groupId, {
        email: inviteEmail.trim() || undefined,
        phone: invitePhone.trim() || undefined,
        roleCode: inviteRole,
      });
      setInviteEmail('');
      setInvitePhone('');
      await loadAll();
      setFeedback(`Invitation created with code ${created.inviteCode}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create invitation.');
    } finally {
      setSendingInvite(false);
    }
  }

  async function handleRevokeInvitation(invitationId: string) {
    if (!groupId) return;
    setError(null);
    setFeedback(null);
    try {
      await groupsApi.revokeInvitation(groupId, invitationId);
      await loadAll();
      setFeedback('Invitation revoked.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke invitation.');
    }
  }

  async function handleApproveRequest(requestId: string) {
    if (!groupId) return;
    setError(null);
    setFeedback(null);
    try {
      await groupsApi.approveRequest(groupId, requestId, 'MEMBER');
      await Promise.all([loadAll(), refreshGroups(groupId)]);
      setFeedback('Membership request approved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to approve request.');
    }
  }

  async function handleRejectRequest(requestId: string) {
    if (!groupId) return;
    setError(null);
    setFeedback(null);
    try {
      await groupsApi.rejectRequest(groupId, requestId);
      await loadAll();
      setFeedback('Membership request rejected.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reject request.');
    }
  }

  if (loading) {
    return <p className="status-banner status-loading">Loading group workspace…</p>;
  }

  if (!group) {
    return (
      <div className="stack">
        <div className="status-banner status-error" role="alert">
          {error || 'Group not found or access denied.'}
        </div>
        <div>
          <Link to="/groups" className="btn btn-secondary">
            Back to My Groups
          </Link>
        </div>
      </div>
    );
  }

  const eligibleTransferTargets = members.filter(
    (m) => m.status === 'ACTIVE' && m.userId !== user?.id,
  );

  return (
    <div className="stack">
      <div className="breadcrumb-row">
        <Link to="/groups">← Back to My Groups</Link>
      </div>

      {feedback && <div className="status-banner status-success">{feedback}</div>}
      {error && (
        <div className="status-banner status-error" role="alert">
          {error}
        </div>
      )}

      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">{group.name}</h2>
            <p className="card-subtitle">
              Status: <strong>{group.status}</strong> · Currency: <strong>{group.currency}</strong>{' '}
              · Your Role: <strong>{group.currentUserRole.name}</strong>
              {group.officialPosition && (
                <>
                  {' '}
                  · Official Position:{' '}
                  <strong>{OFFICIAL_POSITION_LABELS[group.officialPosition]}</strong>
                </>
              )}
            </p>
          </div>
          <div className="action-row">
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleLeaveGroup}>
              Leave Group
            </button>
            {canManageGroup && group.status === 'ACTIVE' && (
              <button type="button" className="btn btn-danger btn-sm" onClick={handleArchiveGroup}>
                Archive Group
              </button>
            )}
          </div>
        </div>

        {canManageGroup && group.status === 'ACTIVE' ? (
          <form className="form-stack" onSubmit={handleUpdateGroup}>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="edit-grp-name">Group name</label>
                <input
                  id="edit-grp-name"
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="edit-grp-cat">Category</label>
                <input
                  id="edit-grp-cat"
                  type="text"
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="edit-grp-desc">Description</label>
              <textarea
                id="edit-grp-desc"
                rows={2}
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
              />
            </div>
            <div>
              <button type="submit" className="btn" disabled={savingGroup}>
                {savingGroup ? 'Saving…' : 'Update Group Details'}
              </button>
            </div>
          </form>
        ) : (
          group.description && <p className="body-copy">{group.description}</p>
        )}
      </section>

      <section className="card">
        <h2 className="card-title">Group Members ({members.length})</h2>
        <p className="card-subtitle">
          Historical financial records are preserved if a member leaves or is removed.
        </p>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Member</th>
                <th>Contact</th>
                <th>Role &amp; Ownership</th>
                <th>Official Position</th>
                <th>Status</th>
                {(canManageRoles || canManageMembers) && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {members.map((member) => {
                const isSelf = member.userId === user?.id;
                const memberIsOwner = member.isOwner ?? member.role.code === 'OWNER';
                const canEditPosition =
                  canManageRoles && member.status === 'ACTIVE' && (!memberIsOwner || isOwner);
                return (
                  <tr key={member.id}>
                    <td>
                      <strong>{member.user.fullName}</strong>
                      {memberIsOwner && <span className="pill">Owner</span>}
                      {member.officialPosition && (
                        <span className="pill">
                          {OFFICIAL_POSITION_LABELS[member.officialPosition]}
                        </span>
                      )}
                      {isSelf && <span className="pill">You</span>}
                    </td>
                    <td>{member.user.email}</td>
                    <td>
                      {canManageRoles && member.status === 'ACTIVE' ? (
                        <select
                          aria-label={`Role for ${member.user.fullName}`}
                          value={member.role.code}
                          onChange={(e) => void handleRoleChange(member.id, e.target.value)}
                          disabled={memberIsOwner && !isOwner}
                        >
                          {roles.map((r) => (
                            <option
                              key={r.id}
                              value={r.code}
                              disabled={r.code === 'OWNER' && !isOwner}
                            >
                              {r.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="pill">{member.role.name}</span>
                      )}
                    </td>
                    <td>
                      {canEditPosition ? (
                        <select
                          aria-label={`Official position for ${member.user.fullName}`}
                          value={member.officialPosition ?? ''}
                          onChange={(e) => void handlePositionChange(member.id, e.target.value)}
                        >
                          <option value="">None</option>
                          <option value="CHAIRPERSON">Chairperson</option>
                          <option value="TREASURER">Treasurer</option>
                          <option value="SECRETARY">Secretary</option>
                          <option value="AUDITOR">Auditor</option>
                        </select>
                      ) : member.officialPosition ? (
                        <span className="pill">
                          {OFFICIAL_POSITION_LABELS[member.officialPosition]}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>{member.status}</td>
                    {(canManageRoles || canManageMembers) && (
                      <td>
                        {canManageMembers && !isSelf && member.status === 'ACTIVE' ? (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => void handleRemoveMember(member.id)}
                          >
                            Remove
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {isOwner && eligibleTransferTargets.length > 0 && (
          <form className="form-stack subcard" onSubmit={handleTransferOwnership}>
            <h3 className="card-title">Transfer Group Ownership</h3>
            <p className="card-subtitle">
              Transferring ownership assigns the Owner role to another active member and sets your
              role to Chairperson.
            </p>
            <div className="action-row">
              <select
                aria-label="Select new group owner"
                value={transferTargetUserId}
                onChange={(e) => setTransferTargetUserId(e.target.value)}
              >
                <option value="">Select active member…</option>
                {eligibleTransferTargets.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.user.fullName} ({m.user.email})
                  </option>
                ))}
              </select>
              <button type="submit" className="btn btn-secondary" disabled={!transferTargetUserId}>
                Transfer Ownership
              </button>
            </div>
          </form>
        )}
      </section>

      {canManageMembers && (
        <section className="card">
          <h2 className="card-title">Member Invitations</h2>
          <p className="card-subtitle">
            Invite a person by email or phone number and assign their initial group role.
          </p>

          <form className="form-stack" onSubmit={handleSendInvitation}>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="inv-email">Email address</label>
                <input
                  id="inv-email"
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="member@example.com"
                />
              </div>
              <div className="field">
                <label htmlFor="inv-phone">Phone number (optional)</label>
                <input
                  id="inv-phone"
                  type="tel"
                  value={invitePhone}
                  onChange={(e) => setInvitePhone(e.target.value)}
                  placeholder="+254712345678"
                />
              </div>
              <div className="field">
                <label htmlFor="inv-role">Role</label>
                <select
                  id="inv-role"
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.code} disabled={r.code === 'OWNER' && !isOwner}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <button type="submit" className="btn" disabled={sendingInvite}>
                {sendingInvite ? 'Sending…' : 'Send Invitation'}
              </button>
            </div>
          </form>

          {invitations.length > 0 && (
            <div className="table-wrap" style={{ marginTop: '1rem' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Recipient</th>
                    <th>Invite Code</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {invitations.map((inv) => (
                    <tr key={inv.id}>
                      <td>{inv.email || inv.phone}</td>
                      <td>
                        <code>{inv.inviteCode}</code>
                      </td>
                      <td>{inv.role.name}</td>
                      <td>{inv.status}</td>
                      <td>
                        {inv.status === 'PENDING' ? (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => void handleRevokeInvitation(inv.id)}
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
      )}

      {canManageMembers && requests.length > 0 && (
        <section className="card">
          <h2 className="card-title">Pending Membership Requests</h2>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Applicant</th>
                  <th>Code Used</th>
                  <th>Message</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {requests.map((req) => (
                  <tr key={req.id}>
                    <td>
                      {req.user.fullName} ({req.user.email})
                    </td>
                    <td>
                      <code>{req.inviteCodeUsed}</code>
                    </td>
                    <td>{req.message || '—'}</td>
                    <td>
                      <div className="action-row">
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => void handleApproveRequest(req.id)}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => void handleRejectRequest(req.id)}
                        >
                          Reject
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
