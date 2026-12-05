import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ExpensesPanel } from '../components/products/ExpensesPanel';
import { FundraisingPanel } from '../components/products/FundraisingPanel';
import { SavingsLendingPanel } from '../components/products/SavingsLendingPanel';
import { SharesPanel } from '../components/products/SharesPanel';
import { WelfarePanel } from '../components/products/WelfarePanel';
import { accountsApi, groupsApi, ledgerApi } from '../services/apiClient';
import type {
  AccountLedgerSummary,
  AccountMemberItem,
  AuditLogItem,
  ContributionVisibility,
  FinancialAccountDetail,
  FinancialTransactionItem,
  GroupMember,
  RoleSummary,
} from '../types/api';

interface LineDraft {
  ledgerAccountId: string;
  side: 'DEBIT' | 'CREDIT';
  amount: string;
  memo: string;
}

const SCALE = 10000n;

function parseToMinorUnits(val: string): bigint | null {
  const trimmed = val.trim();
  if (!/^\d+(\.\d{1,4})?$/.test(trimmed)) return null;
  const [whole, frac = ''] = trimmed.split('.');
  const paddedFrac = frac.padEnd(4, '0');
  return BigInt(whole) * SCALE + BigInt(paddedFrac);
}

function formatMinorUnits(units: bigint): string {
  const whole = units / SCALE;
  const frac = (units % SCALE).toString().padStart(4, '0');
  const trimmedFrac = frac.slice(0, 2);
  const extra = frac.slice(2);
  return extra === '00' ? `${whole}.${trimmedFrac}` : `${whole}.${frac}`;
}

function formatMoneyDisplay(val: string): string {
  const units = parseToMinorUnits(val);
  if (units === null) return val;
  return formatMinorUnits(units);
}

export function AccountDetailPage() {
  const { accountId } = useParams<{ accountId: string }>();
  const navigate = useNavigate();

  const [account, setAccount] = useState<FinancialAccountDetail | null>(null);
  const [ledger, setLedger] = useState<AccountLedgerSummary | null>(null);
  const [transactions, setTransactions] = useState<FinancialTransactionItem[]>([]);
  const [members, setMembers] = useState<AccountMemberItem[]>([]);
  const [groupMembers, setGroupMembers] = useState<GroupMember[]>([]);
  const [roles, setRoles] = useState<RoleSummary[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [selectedTx, setSelectedTx] = useState<FinancialTransactionItem | null>(null);

  // Account edit state
  const [showEditAccount, setShowEditAccount] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPurpose, setEditPurpose] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editVisibility, setEditVisibility] = useState<ContributionVisibility>('TRANSPARENT');
  const [editStatus, setEditStatus] = useState<'DRAFT' | 'ACTIVE' | 'SUSPENDED'>('ACTIVE');
  const [savingAccount, setSavingAccount] = useState(false);

  // Transaction form state
  const [txCategory, setTxCategory] = useState('CONTRIBUTION');
  const [txAmount, setTxAmount] = useState('');
  const [txPaymentMethod, setTxPaymentMethod] = useState('MPESA');
  const [txExtRef, setTxExtRef] = useState('');
  const [txDescription, setTxDescription] = useState('');
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [txReferenceId, setTxReferenceId] = useState('');
  const [postImmediately, setPostImmediately] = useState(true);
  const [lines, setLines] = useState<LineDraft[]>([
    { ledgerAccountId: '', side: 'DEBIT', amount: '', memo: '' },
    { ledgerAccountId: '', side: 'CREDIT', amount: '', memo: '' },
  ]);
  const [submittingTx, setSubmittingTx] = useState(false);

  // Account member grant form
  const [grantUserId, setGrantUserId] = useState('');
  const [grantRoleCode, setGrantRoleCode] = useState('ACCOUNT_MANAGER');

  const canRecord = account?.permissions.includes('RECORD_TRANSACTION') ?? false;
  const canManageTx = account?.permissions.includes('MANAGE_TRANSACTIONS') ?? false;
  const canManageSettings = account?.permissions.includes('MANAGE_ACCOUNT_SETTINGS') ?? false;
  const canManageMembers = account?.permissions.includes('MANAGE_MEMBERS') ?? false;
  const canClose = account?.permissions.includes('CLOSE_ACCOUNT') ?? false;
  const canViewAudit = account?.permissions.includes('VIEW_AUDIT_LOG') ?? false;

  const loadAll = useCallback(async () => {
    if (!accountId) return;
    setLoading(true);
    setError(null);
    try {
      const [acctData, ledgerData, txList, memberList, roleList] = await Promise.all([
        accountsApi.getDetails(accountId),
        ledgerApi.getLedgerSummary(accountId),
        ledgerApi.listTransactions(accountId),
        accountsApi.listMembers(accountId),
        accountsApi.listRoles(accountId),
      ]);
      setAccount(acctData);
      setLedger(ledgerData);
      setTransactions(txList);
      setMembers(memberList);
      setRoles(roleList);

      setEditName(acctData.name);
      setEditPurpose(acctData.purpose ?? '');
      setEditDescription(acctData.description ?? '');
      setEditVisibility(acctData.contributionVisibility);
      if (acctData.status !== 'CLOSED') {
        setEditStatus(acctData.status);
      }

      setLines((prev) => {
        if (prev[0]?.ledgerAccountId || ledgerData.accounts.length < 2) return prev;
        const cashAcct = ledgerData.accounts.find((a) => a.code === '1000') ?? ledgerData.accounts[0];
        const incomeAcct =
          ledgerData.accounts.find((a) => a.code === '4000') ?? ledgerData.accounts[1];
        return [
          { ledgerAccountId: cashAcct.id, side: 'DEBIT', amount: '', memo: '' },
          { ledgerAccountId: incomeAcct.id, side: 'CREDIT', amount: '', memo: '' },
        ];
      });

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

  const totalDebitUnits = lines
    .filter((l) => l.side === 'DEBIT')
    .reduce<bigint>((acc, l) => acc + (parseToMinorUnits(l.amount) ?? 0n), 0n);
  const totalCreditUnits = lines
    .filter((l) => l.side === 'CREDIT')
    .reduce<bigint>((acc, l) => acc + (parseToMinorUnits(l.amount) ?? 0n), 0n);
  const linesBalanced = totalDebitUnits > 0n && totalDebitUnits === totalCreditUnits;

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

  async function handleRecordTransaction(event: FormEvent) {
    event.preventDefault();
    if (!accountId) return;
    setError(null);
    setFeedback(null);

    if (!txAmount.trim() || !txDescription.trim()) {
      setError('Transaction amount and description are required.');
      return;
    }

    const parsedTxAmount = parseToMinorUnits(txAmount);
    if (parsedTxAmount === null || parsedTxAmount <= 0n) {
      setError('Transaction amount must be a positive decimal with up to 4 decimal places.');
      return;
    }
    if (!linesBalanced) {
      setError('Journal lines must be balanced (total debits must equal total credits).');
      return;
    }
    if (totalDebitUnits !== parsedTxAmount) {
      setError('Journal line totals must match the transaction amount.');
      return;
    }

    setSubmittingTx(true);
    try {
      const created = await ledgerApi.createTransaction(accountId, {
        category: txCategory,
        amount: txAmount.trim(),
        paymentMethod: txPaymentMethod || undefined,
        externalReference: txExtRef.trim() || undefined,
        description: txDescription.trim(),
        transactionDate: new Date(`${txDate}T12:00:00.000Z`).toISOString(),
        postImmediately: canManageTx ? postImmediately : false,
        referenceTransactionId:
          txCategory === 'ADJUSTMENT' && txReferenceId ? txReferenceId : undefined,
        lines: lines.map((l) => ({
          ledgerAccountId: l.ledgerAccountId,
          debitAmount: l.side === 'DEBIT' ? l.amount.trim() || '0' : '0',
          creditAmount: l.side === 'CREDIT' ? l.amount.trim() || '0' : '0',
          memo: l.memo.trim() || undefined,
        })),
      });
      setTxAmount('');
      setTxExtRef('');
      setTxDescription('');
      setTxReferenceId('');
      setLines((prev) => prev.map((l) => ({ ...l, amount: '', memo: '' })));
      await loadAll();
      setFeedback(`Transaction ${created.transactionNumber} recorded (${created.status}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record transaction.');
    } finally {
      setSubmittingTx(false);
    }
  }

  async function handleSubmitTransaction(transactionId: string) {
    setError(null);
    setFeedback(null);
    try {
      const submitted = await ledgerApi.submitTransaction(transactionId);
      await loadAll();
      setFeedback(`Transaction ${submitted.transactionNumber} submitted for posting.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit transaction.');
    }
  }

  async function handlePostTransaction(transactionId: string) {
    setError(null);
    setFeedback(null);
    try {
      const posted = await ledgerApi.postTransaction(transactionId);
      await loadAll();
      setFeedback(`Transaction ${posted.transactionNumber} posted to ledger.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post transaction.');
    }
  }

  async function handleReverseTransaction(transactionId: string) {
    const reason = window.prompt('Enter reason for reversing this posted transaction:');
    if (!reason || reason.trim().length < 3) return;
    setError(null);
    setFeedback(null);
    try {
      const rev = await ledgerApi.reverseTransaction(transactionId, reason.trim());
      await loadAll();
      setFeedback(`Reversal entry ${rev.transactionNumber} posted.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reverse transaction.');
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

  async function handleGrantAccess(event: FormEvent) {
    event.preventDefault();
    if (!accountId || !grantUserId) return;
    setError(null);
    setFeedback(null);
    try {
      await accountsApi.addMember(accountId, { userId: grantUserId, roleCode: grantRoleCode });
      setGrantUserId('');
      await loadAll();
      setFeedback('Account access granted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to grant account access.');
    }
  }

  async function handleRevokeAccess(memberId: string) {
    if (!accountId) return;
    setError(null);
    setFeedback(null);
    try {
      await accountsApi.removeMember(accountId, memberId);
      await loadAll();
      setFeedback('Account access revoked.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke account access.');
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

  const existingMemberUserIds = new Set(members.map((m) => m.userId));
  const eligibleGroupMembers = groupMembers.filter((gm) => !existingMemberUserIds.has(gm.userId));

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

      <section className="card">
        <div className="card-header">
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

        <dl className="metrics-grid">
          <div className="metric">
            <dt>Recorded Balance</dt>
            <dd>
              {account.currency} {ledger.recordedBalance}
            </dd>
          </div>
          <div className="metric">
            <dt>Total Posted Debits</dt>
            <dd>
              {account.currency} {ledger.totalDebits}
            </dd>
          </div>
          <div className="metric">
            <dt>Total Posted Credits</dt>
            <dd>
              {account.currency} {ledger.totalCredits}
            </dd>
          </div>
          <div className="metric">
            <dt>Ledger Integrity</dt>
            <dd className={ledger.isBalanced ? 'text-ok' : 'text-warn'}>
              {ledger.isBalanced ? 'BALANCED' : 'UNBALANCED'}
            </dd>
          </div>
        </dl>
      </section>

      {account.accountType === 'FUNDRAISING' && (
        <FundraisingPanel
          accountId={account.id}
          currency={account.currency}
          permissions={account.permissions}
          onLedgerUpdated={loadAll}
        />
      )}

      {account.accountType === 'SHARE_SAVINGS' && (
        <SharesPanel
          accountId={account.id}
          currency={account.currency}
          permissions={account.permissions}
          onLedgerUpdated={loadAll}
        />
      )}

      {account.accountType === 'SAVINGS_LENDING' && (
        <SavingsLendingPanel
          accountId={account.id}
          currency={account.currency}
          permissions={account.permissions}
          onLedgerUpdated={loadAll}
        />
      )}

      {account.accountType === 'WELFARE_EMERGENCY' && (
        <WelfarePanel
          accountId={account.id}
          currency={account.currency}
          permissions={account.permissions}
          onLedgerUpdated={loadAll}
        />
      )}

      <ExpensesPanel
        accountId={account.id}
        currency={account.currency}
        permissions={account.permissions}
        onLedgerUpdated={loadAll}
      />

      {canRecord && account.status === 'ACTIVE' && (
        <section className="card">
          <h2 className="card-title">Record Double-Entry Transaction</h2>
          <p className="card-subtitle">
            Every posted transaction requires balanced debit and credit journal lines.
          </p>

          <form className="form-stack" onSubmit={handleRecordTransaction}>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="tx-category">Category</label>
                <select
                  id="tx-category"
                  value={txCategory}
                  onChange={(e) => setTxCategory(e.target.value)}
                >
                  <option value="CONTRIBUTION">Contribution</option>
                  <option value="SAVINGS_DEPOSIT">Savings Deposit</option>
                  <option value="EXPENSE">Expense</option>
                  <option value="WITHDRAWAL">Withdrawal</option>
                  <option value="ADJUSTMENT">Adjustment</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="tx-amount">Amount ({account.currency})</label>
                <input
                  id="tx-amount"
                  type="text"
                  value={txAmount}
                  onChange={(e) => setTxAmount(e.target.value)}
                  placeholder="1500.00"
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="tx-date">Transaction date</label>
                <input
                  id="tx-date"
                  type="date"
                  value={txDate}
                  onChange={(e) => setTxDate(e.target.value)}
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="tx-method">Payment method</label>
                <select
                  id="tx-method"
                  value={txPaymentMethod}
                  onChange={(e) => setTxPaymentMethod(e.target.value)}
                >
                  <option value="MPESA">M-Pesa</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="CASH">Cash</option>
                  <option value="CHEQUE">Cheque</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="tx-ref">External reference (optional)</label>
                <input
                  id="tx-ref"
                  type="text"
                  value={txExtRef}
                  onChange={(e) => setTxExtRef(e.target.value)}
                  placeholder="MPESA-QWE12345"
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="tx-desc">Description</label>
              <input
                id="tx-desc"
                type="text"
                value={txDescription}
                onChange={(e) => setTxDescription(e.target.value)}
                placeholder="Member contribution receipt"
                required
              />
            </div>

            {txCategory === 'ADJUSTMENT' && (
              <div className="field">
                <label htmlFor="tx-ref-original">Original transaction being adjusted (optional)</label>
                <select
                  id="tx-ref-original"
                  value={txReferenceId}
                  onChange={(e) => setTxReferenceId(e.target.value)}
                >
                  <option value="">None (standalone adjustment)</option>
                  {transactions
                    .filter((t) => t.status === 'POSTED' || t.status === 'REVERSED')
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.transactionNumber} — {t.description} ({t.currency}{' '}
                        {formatMoneyDisplay(t.amount)})
                      </option>
                    ))}
                </select>
              </div>
            )}

            <div className="subcard">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Journal Lines</h3>
                  <p className="card-subtitle">
                    Debits: {formatMinorUnits(totalDebitUnits)} · Credits:{' '}
                    {formatMinorUnits(totalCreditUnits)} ·{' '}
                    <strong className={linesBalanced ? 'text-ok' : 'text-warn'}>
                      {linesBalanced ? 'Balanced' : 'Unbalanced'}
                    </strong>
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    setLines((prev) => [
                      ...prev,
                      {
                        ledgerAccountId: ledger.accounts[0]?.id ?? '',
                        side: 'DEBIT',
                        amount: '',
                        memo: '',
                      },
                    ])
                  }
                >
                  + Add Line
                </button>
              </div>

              <div className="form-stack">
                {lines.map((line, idx) => (
                  <div key={idx} className="form-grid">
                    <div className="field">
                      <label>Ledger account</label>
                      <select
                        value={line.ledgerAccountId}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, ledgerAccountId: e.target.value } : item,
                            ),
                          )
                        }
                      >
                        {ledger.accounts.map((la) => (
                          <option key={la.id} value={la.id}>
                            {la.code} — {la.name} ({la.category})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label>Entry side</label>
                      <select
                        value={line.side}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, side: e.target.value as 'DEBIT' | 'CREDIT' }
                                : item,
                            ),
                          )
                        }
                      >
                        <option value="DEBIT">Debit</option>
                        <option value="CREDIT">Credit</option>
                      </select>
                    </div>
                    <div className="field">
                      <label>Amount</label>
                      <input
                        type="text"
                        value={line.amount}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, amount: e.target.value } : item,
                            ),
                          )
                        }
                        placeholder="1500.00"
                        required
                      />
                    </div>
                    <div className="field">
                      <label>Memo (optional)</label>
                      <input
                        type="text"
                        value={line.memo}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, memo: e.target.value } : item,
                            ),
                          )
                        }
                        placeholder="Line memo"
                      />
                    </div>
                    {lines.length > 2 && (
                      <div className="field" style={{ justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            setLines((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {canManageTx && (
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <input
                  type="checkbox"
                  checked={postImmediately}
                  onChange={(e) => setPostImmediately(e.target.checked)}
                />
                <span>Post immediately to ledger (creates immutable journal entry)</span>
              </label>
            )}

            <div>
              <button type="submit" className="btn" disabled={submittingTx}>
                {submittingTx ? 'Recording…' : 'Record Transaction'}
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="card">
        <h2 className="card-title">Transactions &amp; Journal History ({transactions.length})</h2>
        {transactions.length === 0 ? (
          <p className="card-subtitle">No transactions recorded yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Number</th>
                  <th>Date</th>
                  <th>Category</th>
                  <th>Description</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {transactions.map((tx) => (
                  <tr key={tx.id}>
                    <td>
                      <code>{tx.transactionNumber}</code>
                    </td>
                    <td>{new Date(tx.transactionDate).toLocaleDateString()}</td>
                    <td>{tx.category}</td>
                    <td>{tx.description}</td>
                    <td>
                      {tx.currency} {formatMoneyDisplay(tx.amount)}
                    </td>
                    <td>
                      <span className="pill">{tx.status}</span>
                    </td>
                    <td>
                      <div className="action-row">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            setSelectedTx((prev) => (prev?.id === tx.id ? null : tx))
                          }
                        >
                          {selectedTx?.id === tx.id ? 'Hide' : 'Details'}
                        </button>
                        {canRecord && tx.status === 'DRAFT' && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => void handleSubmitTransaction(tx.id)}
                          >
                            Submit
                          </button>
                        )}
                        {canManageTx && (tx.status === 'DRAFT' || tx.status === 'SUBMITTED') && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => void handlePostTransaction(tx.id)}
                          >
                            Post
                          </button>
                        )}
                        {canManageTx && tx.status === 'POSTED' && tx.category !== 'REVERSAL' && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => void handleReverseTransaction(tx.id)}
                          >
                            Reverse
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {selectedTx && (
          <div className="subcard">
            <h3 className="card-title">
              Transaction Details: {selectedTx.transactionNumber} ({selectedTx.status})
            </h3>
            <p className="card-subtitle">
              Recorded by {selectedTx.recordedBy.fullName}
              {selectedTx.approvedBy ? ` · Approved/Posted by ${selectedTx.approvedBy.fullName}` : ''}
              {selectedTx.reversalOf
                ? ` · Reverses ${selectedTx.reversalOf.transactionNumber}`
                : ''}
              {selectedTx.reversedByTransactions && selectedTx.reversedByTransactions.length > 0
                ? ` · Reversed by ${selectedTx.reversedByTransactions.map((r) => r.transactionNumber).join(', ')}`
                : ''}
              {selectedTx.reversalReason ? ` · Reversal Reason: ${selectedTx.reversalReason}` : ''}
            </p>
            {selectedTx.references
              ?.filter((r) => r.provider === 'ADJUSTMENT_ORIGINAL_TX')
              .map((r) => (
                <p key={r.id} className="card-subtitle">
                  Adjustment linked to original transaction ID: <code>{r.referenceCode}</code>
                </p>
              ))}
            {selectedTx.journalEntries.length > 0 ? (
              selectedTx.journalEntries.map((entry) => (
                <div key={entry.id} style={{ marginTop: '0.75rem' }}>
                  <p className="card-subtitle">
                    Journal Entry <code>{entry.entryNumber}</code> · Posted{' '}
                    {new Date(entry.postedAt).toLocaleString()}
                  </p>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Ledger Account</th>
                          <th>Debit</th>
                          <th>Credit</th>
                          <th>Memo</th>
                        </tr>
                      </thead>
                      <tbody>
                        {entry.lines.map((line) => (
                          <tr key={line.id}>
                            <td>
                              {line.ledgerAccount.code} — {line.ledgerAccount.name}
                            </td>
                            <td>{formatMoneyDisplay(line.debitAmount)}</td>
                            <td>{formatMoneyDisplay(line.creditAmount)}</td>
                            <td>{line.memo ?? '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))
            ) : (
              <p className="card-subtitle">Draft transaction — not yet posted to the ledger.</p>
            )}
          </div>
        )}
      </section>

      <section className="card">
        <h2 className="card-title">Chart of Accounts &amp; Derived Balances</h2>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Account Name</th>
                <th>Category</th>
                <th>Debits</th>
                <th>Credits</th>
                <th>Balance</th>
              </tr>
            </thead>
            <tbody>
              {ledger.accounts.map((la) => (
                <tr key={la.id}>
                  <td>
                    <code>{la.code}</code>
                  </td>
                  <td>{la.name}</td>
                  <td>{la.category}</td>
                  <td>{la.totalDebits}</td>
                  <td>{la.totalCredits}</td>
                  <td>
                    <strong>{la.balance}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h2 className="card-title">Account Access &amp; Permissions ({members.length})</h2>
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
            <h3 className="card-title">Grant Account Access to Group Member</h3>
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
      {canViewAudit && (
        <section className="card">
          <h2 className="card-title">Immutable Audit Trail ({auditLogs.length})</h2>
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
      )}
    </div>
  );
}
