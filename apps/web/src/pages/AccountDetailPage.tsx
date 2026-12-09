import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AccountAuditAccessTab } from '../components/account/AccountAuditAccessTab';
import {
  AccountOverviewTab,
  type ProductOverviewData,
} from '../components/account/AccountOverviewTab';
import { AccountTransactionsTab } from '../components/account/AccountTransactionsTab';
import { ExpensesPanel } from '../components/products/ExpensesPanel';
import { FundraisingPanel } from '../components/products/FundraisingPanel';
import { ReconciliationPanel } from '../components/products/ReconciliationPanel';
import { SavingsLendingPanel } from '../components/products/SavingsLendingPanel';
import { SharesPanel } from '../components/products/SharesPanel';
import { WelfarePanel } from '../components/products/WelfarePanel';
import {
  accountsApi,
  fundraisingApi,
  groupsApi,
  ledgerApi,
  reconciliationApi,
  savingsLendingApi,
  sharesApi,
  welfareApi,
} from '../services/apiClient';
import type {
  AccountLedgerSummary,
  AccountMemberItem,
  AuditLogItem,
  ContributionVisibility,
  FinancialAccountDetail,
  FinancialIntegrityReport,
  FinancialTransactionItem,
  GroupMember,
  ReconciliationPolicy,
  ReconciliationSessionItem,
  RoleSummary,
} from '../types/api';

type AccountTabId =
  | 'overview'
  | 'fundraising'
  | 'expenses'
  | 'shares'
  | 'savings-loans'
  | 'welfare'
  | 'transactions'
  | 'reconciliation'
  | 'audit-access';

interface AccountTabDef {
  id: AccountTabId;
  label: string;
}

export function AccountDetailPage() {
  const { accountId } = useParams<{ accountId: string }>();
  const navigate = useNavigate();

  const [account, setAccount] = useState<FinancialAccountDetail | null>(null);
  const [ledger, setLedger] = useState<AccountLedgerSummary | null>(null);
  const [integrityReport, setIntegrityReport] = useState<FinancialIntegrityReport | null>(null);
  const [reconciliationSessions, setReconciliationSessions] = useState<
    ReconciliationSessionItem[]
  >([]);
  const [productOverview, setProductOverview] = useState<ProductOverviewData>({});
  const [transactions, setTransactions] = useState<FinancialTransactionItem[]>([]);
  const [members, setMembers] = useState<AccountMemberItem[]>([]);
  const [groupMembers, setGroupMembers] = useState<GroupMember[]>([]);
  const [roles, setRoles] = useState<RoleSummary[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);

  const [activeTab, setActiveTab] = useState<AccountTabId>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Account edit state
  const [showEditAccount, setShowEditAccount] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPurpose, setEditPurpose] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editVisibility, setEditVisibility] = useState<ContributionVisibility>('TRANSPARENT');
  const [editStatus, setEditStatus] = useState<'DRAFT' | 'ACTIVE' | 'SUSPENDED'>('ACTIVE');
  const [editReconciliationPolicy, setEditReconciliationPolicy] = useState<ReconciliationPolicy>(
    'EXTERNAL_RECONCILIATION_OPTIONAL',
  );
  const [savingAccount, setSavingAccount] = useState(false);

  // Reopen account state
  const [showReopenForm, setShowReopenForm] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [reopening, setReopening] = useState(false);

  const canRecord = account?.permissions.includes('RECORD_TRANSACTION') ?? false;
  const canManageTx = account?.permissions.includes('MANAGE_TRANSACTIONS') ?? false;
  const canManageSettings = account?.permissions.includes('MANAGE_ACCOUNT_SETTINGS') ?? false;
  const canManageMembers = account?.permissions.includes('MANAGE_MEMBERS') ?? false;
  const canClose = account?.permissions.includes('CLOSE_ACCOUNT') ?? false;
  const canReopen = account?.permissions.includes('REOPEN_FINANCIAL_ACCOUNT') ?? false;
  const canViewAudit = account?.permissions.includes('VIEW_AUDIT_LOG') ?? false;

  const visibleTabs = useMemo<AccountTabDef[]>(() => {
    if (!account) return [];
    const tabs: AccountTabDef[] = [{ id: 'overview', label: 'Overview' }];

    if (account.accountType === 'FUNDRAISING') {
      tabs.push({ id: 'fundraising', label: 'Fundraising' });
    }
    tabs.push({ id: 'expenses', label: 'Expenses' });

    if (account.accountType === 'SHARE_SAVINGS') {
      tabs.push({ id: 'shares', label: 'Shares' });
    }
    if (account.accountType === 'SAVINGS_LENDING') {
      tabs.push({ id: 'savings-loans', label: 'Savings & Loans' });
    }
    if (account.accountType === 'WELFARE_EMERGENCY') {
      tabs.push({ id: 'welfare', label: 'Welfare' });
    }

    tabs.push(
      { id: 'transactions', label: 'Transactions' },
      { id: 'reconciliation', label: 'Reconciliation' },
      { id: 'audit-access', label: 'Audit & Access' },
    );

    return tabs;
  }, [account]);

  useEffect(() => {
    setActiveTab('overview');
  }, [accountId]);

  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.some((t) => t.id === activeTab)) {
      setActiveTab('overview');
    }
  }, [visibleTabs, activeTab]);

  const loadAll = useCallback(async () => {
    if (!accountId) return;
    setLoading(true);
    setError(null);
    try {
      const [acctData, ledgerData, txList, memberList, roleList, integrity, reconSessions] =
        await Promise.all([
          accountsApi.getDetails(accountId),
          ledgerApi.getLedgerSummary(accountId),
          ledgerApi.listTransactions(accountId),
          accountsApi.listMembers(accountId),
          accountsApi.listRoles(accountId),
          ledgerApi.getIntegrityReport(accountId).catch(() => null),
          reconciliationApi.listSessions(accountId).catch(() => []),
        ]);
      setAccount(acctData);
      setLedger(ledgerData);
      setTransactions(txList);
      setMembers(memberList);
      setRoles(roleList);
      setIntegrityReport(integrity);
      setReconciliationSessions(reconSessions);

      setEditName(acctData.name);
      setEditPurpose(acctData.purpose ?? '');
      setEditDescription(acctData.description ?? '');
      setEditVisibility(acctData.contributionVisibility);
      setEditReconciliationPolicy(
        acctData.configuration?.reconciliationPolicy ?? 'EXTERNAL_RECONCILIATION_OPTIONAL',
      );
      if (acctData.status !== 'CLOSED') {
        setEditStatus(acctData.status);
      }

      const extraCalls: Promise<void>[] = [];
      if (acctData.permissions.includes('MANAGE_MEMBERS')) {
        extraCalls.push(
          groupsApi.listMembers(acctData.groupId).then((gMembers) => {
            setGroupMembers(gMembers);
          }),
        );
      }
      if (acctData.permissions.includes('VIEW_AUDIT_LOG')) {
        extraCalls.push(
          accountsApi.listAuditLogs(accountId).then((logs) => {
            setAuditLogs(logs);
          }),
        );
      }

      if (acctData.accountType === 'FUNDRAISING') {
        extraCalls.push(
          fundraisingApi
            .getSummary(accountId)
            .then((fundraising) => setProductOverview({ fundraising }))
            .catch(() => setProductOverview({})),
        );
      } else if (acctData.accountType === 'SHARE_SAVINGS') {
        extraCalls.push(
          sharesApi
            .getSummary(accountId)
            .then((shares) => setProductOverview({ shares }))
            .catch(() => setProductOverview({})),
        );
      } else if (acctData.accountType === 'SAVINGS_LENDING') {
        extraCalls.push(
          Promise.all([
            savingsLendingApi.getSavings(accountId).catch(() => null),
            savingsLendingApi.getLoanConfig(accountId).catch(() => null),
            savingsLendingApi.listLoans(accountId).catch(() => []),
          ]).then(([savings, loanCfgResp, loans]) => {
            const loanConfig =
              loanCfgResp && 'configuration' in loanCfgResp ? loanCfgResp.configuration : loanCfgResp;
            setProductOverview({ savings, loanConfig, loans });
          }),
        );
      } else if (acctData.accountType === 'WELFARE_EMERGENCY') {
        extraCalls.push(
          welfareApi
            .getSummary(accountId)
            .then((welfare) => setProductOverview({ welfare }))
            .catch(() => setProductOverview({})),
        );
      } else {
        setProductOverview({});
      }

      if (extraCalls.length > 0) {
        await Promise.all(extraCalls);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load financial account.');
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleUpdateAccount(event: FormEvent) {
    event.preventDefault();
    if (!accountId) return;
    setError(null);
    setFeedback(null);
    if (editName.trim().length < 2) {
      setError('Account name must be at least 2 characters.');
      return;
    }
    setSavingAccount(true);
    try {
      await accountsApi.update(accountId, {
        name: editName.trim(),
        purpose: editPurpose.trim() || null,
        description: editDescription.trim() || null,
        contributionVisibility: editVisibility,
        status: editStatus,
        reconciliationPolicy: editReconciliationPolicy,
      });
      setShowEditAccount(false);
      await loadAll();
      setFeedback('Account settings updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update account.');
    } finally {
      setSavingAccount(false);
    }
  }

  async function handleDeactivateAccount(targetStatus: 'SUSPENDED' | 'CLOSED' = 'CLOSED') {
    if (!accountId) return;
    setError(null);
    setFeedback(null);
    try {
      await accountsApi.deactivate(accountId, targetStatus);
      await loadAll();
      setFeedback(
        targetStatus === 'CLOSED'
          ? 'Account closed. Historical ledger records remain preserved.'
          : 'Account suspended. Historical ledger records remain preserved.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update account status.');
    }
  }

  async function handleDeleteAccount() {
    if (!accountId) return;
    setError(null);
    setFeedback(null);
    try {
      await accountsApi.delete(accountId);
      navigate('/accounts', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete account.');
    }
  }

  async function handleReopenAccount(event: FormEvent) {
    event.preventDefault();
    if (!accountId) return;
    setError(null);
    setFeedback(null);
    const trimmed = reopenReason.trim();
    if (trimmed.length < 5) {
      setError('Please provide a reopening reason of at least 5 characters.');
      return;
    }
    setReopening(true);
    try {
      await accountsApi.reopen(accountId, trimmed);
      setShowReopenForm(false);
      setReopenReason('');
      await loadAll();
      setFeedback('Financial account reopened and restored to ACTIVE status. Closure history preserved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reopen financial account.');
    } finally {
      setReopening(false);
    }
  }

  if (loading) {
    return <p className="status-banner status-loading">Loading financial account and ledger…</p>;
  }

  if (!account || !ledger) {
    return (
      <div className="stack">
        <div className="status-banner status-error" role="alert">
          {error || 'Financial account not found or access denied.'}
        </div>
        <div>
          <Link to="/accounts" className="btn btn-secondary">
            Back to Financial Accounts
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="breadcrumb-row">
        <Link to="/accounts">← Back to Financial Accounts</Link>
      </div>

      {feedback && <div className="status-banner status-success">{feedback}</div>}
      {error && (
        <div className="status-banner status-error" role="alert">
          {error}
        </div>
      )}

      {!ledger.isBalanced && (
        <div className="status-banner status-error" role="alert">
          Financial Warning: Ledger trial balance is unbalanced (Debits: {account.currency}{' '}
          {ledger.totalDebits}, Credits: {account.currency} {ledger.totalCredits}).
        </div>
      )}

      {integrityReport && !integrityReport.isHealthy && (
        <div className="status-banner status-warn" role="alert">
          Financial Integrity Warning: Cross-product integrity issues were detected. Review the
          Financial Integrity Report in Overview.
        </div>
      )}

      {account.status !== 'ACTIVE' && (
        <div className="status-banner status-warn">
          Account Status: <strong>{account.status}</strong>.{' '}
          {account.status === 'CLOSED'
            ? 'This account is read-only. Historical ledger, closure, and audit records remain preserved.'
            : 'New transaction recording is disabled while the account is not active.'}
          {account.closedAt && (
            <span>
              {' '}
              Closed on {new Date(account.closedAt).toLocaleString()}
              {account.closedBy ? ` by ${account.closedBy.fullName}` : ''}.
            </span>
          )}
        </div>
      )}

      {account.reopenCount && account.reopenCount > 0 ? (
        <div className="status-banner">
          Reopened {account.reopenCount} time{account.reopenCount === 1 ? '' : 's'}
          {account.reopenedAt ? ` (latest: ${new Date(account.reopenedAt).toLocaleString()}` : ''}
          {account.reopenedBy ? ` by ${account.reopenedBy.fullName}` : ''}
          {account.reopenedAt ? ')' : ''}
          {account.lastReopenReason ? ` — Reason: ${account.lastReopenReason}` : ''}
        </div>
      ) : null}

      <section className="card">
        <div className="card-header" style={{ marginBottom: showEditAccount ? '1rem' : 0 }}>
          <div>
            <h2 className="card-title">{account.name}</h2>
            <p className="card-subtitle">
              {account.accountType.replace(/_/g, ' ')} · Status: <strong>{account.status}</strong>{' '}
              · Your Role: <strong>{account.currentUserRole.name}</strong>
            </p>
          </div>
          <div className="action-row">
            {canManageSettings && account.status !== 'CLOSED' && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowEditAccount((prev) => !prev)}
              >
                {showEditAccount ? 'Cancel Edit' : 'Edit Settings'}
              </button>
            )}
            {canClose && account.status === 'ACTIVE' && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void handleDeactivateAccount('SUSPENDED')}
              >
                Suspend
              </button>
            )}
            {canClose && account.status !== 'CLOSED' && (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => void handleDeactivateAccount('CLOSED')}
              >
                Close Account
              </button>
            )}
            {canReopen && account.status === 'CLOSED' && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setShowReopenForm((prev) => !prev)}
              >
                {showReopenForm ? 'Cancel Reopen' : 'Reopen Account'}
              </button>
            )}
            {canClose && account.postedTransactionCount === 0 && (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => void handleDeleteAccount()}
              >
                Delete Unused
              </button>
            )}
          </div>
        </div>

        {showEditAccount && canManageSettings && account.status !== 'CLOSED' && (
          <form className="form-stack subcard" onSubmit={handleUpdateAccount}>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="edit-acct-name">Account name</label>
                <input
                  id="edit-acct-name"
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="edit-acct-status">Status</label>
                <select
                  id="edit-acct-status"
                  value={editStatus}
                  onChange={(e) =>
                    setEditStatus(e.target.value as 'DRAFT' | 'ACTIVE' | 'SUSPENDED')
                  }
                >
                  <option value="DRAFT">Draft</option>
                  <option value="ACTIVE">Active</option>
                  <option value="SUSPENDED">Suspended</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="edit-acct-vis">Contribution visibility</label>
                <select
                  id="edit-acct-vis"
                  value={editVisibility}
                  onChange={(e) => setEditVisibility(e.target.value as ContributionVisibility)}
                >
                  <option value="TRANSPARENT">Transparent</option>
                  <option value="PRIVATE">Private</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="edit-acct-recon-policy">Reconciliation policy</label>
                <select
                  id="edit-acct-recon-policy"
                  value={editReconciliationPolicy}
                  onChange={(e) =>
                    setEditReconciliationPolicy(e.target.value as ReconciliationPolicy)
                  }
                >
                  <option value="INTERNAL_ONLY">Internal ledger only</option>
                  <option value="EXTERNAL_RECONCILIATION_OPTIONAL">
                    External reconciliation optional
                  </option>
                  <option value="EXTERNAL_RECONCILIATION_REQUIRED">
                    External reconciliation required
                  </option>
                </select>
              </div>
            </div>
            <div className="field">
              <label htmlFor="edit-acct-purpose">Purpose</label>
              <input
                id="edit-acct-purpose"
                type="text"
                value={editPurpose}
                onChange={(e) => setEditPurpose(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="edit-acct-desc">Description</label>
              <textarea
                id="edit-acct-desc"
                rows={2}
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
              />
            </div>
            <div>
              <button type="submit" className="btn btn-sm" disabled={savingAccount}>
                {savingAccount ? 'Saving…' : 'Save Account Settings'}
              </button>
            </div>
          </form>
        )}
        {showReopenForm && canReopen && account.status === 'CLOSED' && (
          <form className="form-stack subcard" onSubmit={handleReopenAccount}>
            <h3 className="card-title">Reopen Closed Financial Account</h3>
            <p className="card-subtitle">
              Reopening restores this account to ACTIVE status while preserving original closure
              timestamps and all historical ledger transactions.
            </p>
            <div className="field">
              <label htmlFor="reopen-reason">Reason for reopening (required)</label>
              <textarea
                id="reopen-reason"
                rows={2}
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                placeholder="e.g., Final pledge settlement received after closure"
                required
                minLength={5}
              />
            </div>
            <div>
              <button type="submit" className="btn btn-sm" disabled={reopening}>
                {reopening ? 'Reopening…' : 'Confirm Reopen Account'}
              </button>
            </div>
          </form>
        )}
      </section>

      <nav className="account-tabs" aria-label="Account sections" role="tablist">
        {visibleTabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls={`tabpanel-${tab.id}`}
              className={`account-tab ${isActive ? 'is-active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      <div
        id={`tabpanel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`tab-${activeTab}`}
        className="account-tabpanel"
      >
        {activeTab === 'overview' && (
          <AccountOverviewTab
            account={account}
            ledger={ledger}
            integrityReport={integrityReport}
            reconciliationSessions={reconciliationSessions}
            productOverview={productOverview}
            onSelectTab={(tabId) => setActiveTab(tabId as AccountTabId)}
          />
        )}

        {activeTab === 'fundraising' && account.accountType === 'FUNDRAISING' && (
          <FundraisingPanel
            accountId={account.id}
            currency={account.currency}
            accountStatus={account.status}
            permissions={account.permissions}
            onLedgerUpdated={loadAll}
          />
        )}

        {activeTab === 'expenses' && (
          <ExpensesPanel
            accountId={account.id}
            currency={account.currency}
            accountStatus={account.status}
            permissions={account.permissions}
            onLedgerUpdated={loadAll}
          />
        )}

        {activeTab === 'shares' && account.accountType === 'SHARE_SAVINGS' && (
          <SharesPanel
            accountId={account.id}
            currency={account.currency}
            accountStatus={account.status}
            permissions={account.permissions}
            onLedgerUpdated={loadAll}
          />
        )}

        {activeTab === 'savings-loans' && account.accountType === 'SAVINGS_LENDING' && (
          <SavingsLendingPanel
            accountId={account.id}
            currency={account.currency}
            accountStatus={account.status}
            permissions={account.permissions}
            onLedgerUpdated={loadAll}
          />
        )}

        {activeTab === 'welfare' && account.accountType === 'WELFARE_EMERGENCY' && (
          <WelfarePanel
            accountId={account.id}
            currency={account.currency}
            accountStatus={account.status}
            permissions={account.permissions}
            onLedgerUpdated={loadAll}
          />
        )}

        {activeTab === 'transactions' && (
          <AccountTransactionsTab
            account={account}
            ledger={ledger}
            transactions={transactions}
            canRecord={canRecord}
            canManageTx={canManageTx}
            onReload={loadAll}
            onFeedback={setFeedback}
            onError={setError}
          />
        )}

        {activeTab === 'reconciliation' && (
          <ReconciliationPanel
            accountId={account.id}
            currency={account.currency}
            accountStatus={account.status}
            reconciliationPolicy={
              account.configuration?.reconciliationPolicy ?? 'EXTERNAL_RECONCILIATION_OPTIONAL'
            }
            permissions={account.permissions}
            onLedgerUpdated={loadAll}
          />
        )}

        {activeTab === 'audit-access' && (
          <AccountAuditAccessTab
            accountId={account.id}
            members={members}
            groupMembers={groupMembers}
            roles={roles}
            auditLogs={auditLogs}
            canManageMembers={canManageMembers}
            canViewAudit={canViewAudit}
            onReload={loadAll}
            onFeedback={setFeedback}
            onError={setError}
          />
        )}
      </div>
    </div>
  );
}
