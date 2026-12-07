import { useState, type FormEvent } from 'react';
import { accountsApi } from '../../services/apiClient';
import type {
  AccountMemberItem,
  AuditLogItem,
  GroupMember,
  RoleSummary,
} from '../../types/api';

interface AccountAuditAccessTabProps {
  accountId: string;
  members: AccountMemberItem[];
  groupMembers: GroupMember[];
  roles: RoleSummary[];
  auditLogs: AuditLogItem[];
  canManageMembers: boolean;
  canViewAudit: boolean;
  onReload: () => Promise<void>;
  onFeedback: (msg: string | null) => void;
  onError: (msg: string | null) => void;
}

export function AccountAuditAccessTab({
  accountId,
  members,
  groupMembers,
  roles,
  auditLogs,
  canManageMembers,
  canViewAudit,
  onReload,
  onFeedback,
  onError,
}: AccountAuditAccessTabProps) {
  const [grantUserId, setGrantUserId] = useState('');
  const [grantRoleCode, setGrantRoleCode] = useState('ACCOUNT_MANAGER');

  const existingMemberUserIds = new Set(members.map((m) => m.userId));
  const eligibleGroupMembers = groupMembers.filter((gm) => !existingMemberUserIds.has(gm.userId));

  async function handleGrantAccess(event: FormEvent) {
    event.preventDefault();
    if (!grantUserId) return;
    onError(null);
    onFeedback(null);
    try {
      await accountsApi.addMember(accountId, { userId: grantUserId, roleCode: grantRoleCode });
      setGrantUserId('');
      await onReload();
      onFeedback('Account access granted.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to grant account access.');
    }
  }

  async function handleRevokeAccess(memberId: string) {
    onError(null);
    onFeedback(null);
    try {
      await accountsApi.removeMember(accountId, memberId);
      await onReload();
      onFeedback('Account access revoked.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to revoke account access.');
    }
  }

  return (
    <div className="stack">
      <section className="card">
        <h3 className="card-title">Account Access &amp; Permissions ({members.length})</h3>
        <p className="card-subtitle">
          Group membership does not grant automatic access to financial accounts.
        </p>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Member</th>
                <th>Role</th>
                <th>Status</th>
                {canManageMembers && <th>Action</th>}
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id}>
                  <td>
                    {m.user.fullName} ({m.user.email})
                  </td>
                  <td>
                    <span className="pill">{m.role.name}</span>
                  </td>
                  <td>{m.status}</td>
                  {canManageMembers && (
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void handleRevokeAccess(m.id)}
                      >
                        Revoke
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {canManageMembers && eligibleGroupMembers.length > 0 && (
          <form className="form-stack subcard" onSubmit={handleGrantAccess}>
            <h4 className="card-title">Grant Account Access to Group Member</h4>
            <div className="action-row">
              <select
                aria-label="Select group member"
                value={grantUserId}
                onChange={(e) => setGrantUserId(e.target.value)}
              >
                <option value="">Select group member…</option>
                {eligibleGroupMembers.map((gm) => (
                  <option key={gm.userId} value={gm.userId}>
                    {gm.user.fullName} ({gm.user.email})
                  </option>
                ))}
              </select>
              <select
                aria-label="Select account role"
                value={grantRoleCode}
                onChange={(e) => setGrantRoleCode(e.target.value)}
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.code}>
                    {r.name}
                  </option>
                ))}
              </select>
              <button type="submit" className="btn btn-sm" disabled={!grantUserId}>
                Grant Access
              </button>
            </div>
          </form>
        )}
      </section>

      {canViewAudit ? (
        <section className="card">
          <h3 className="card-title">Immutable Audit Trail ({auditLogs.length})</h3>
          {auditLogs.length === 0 ? (
            <p className="card-subtitle">No audit records found for this account.</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Action</th>
                    <th>Actor</th>
                    <th>Resource</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td>{new Date(log.createdAt).toLocaleString()}</td>
                      <td>
                        <code>{log.action}</code>
                      </td>
                      <td>{log.actor?.fullName ?? 'System'}</td>
                      <td>{log.resourceType}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <section className="card">
          <h3 className="card-title">Immutable Audit Trail</h3>
          <p className="card-subtitle">
            You do not have permission (<code>VIEW_AUDIT_LOG</code>) to view this account&apos;s
            audit history.
          </p>
        </section>
      )}
    </div>
  );
}
