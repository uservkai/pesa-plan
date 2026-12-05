import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { accountsApi, groupsApi, ledgerApi } from '../services/apiClient';
import type {
  AccountLedgerSummary,
  AccountMemberItem,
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

function toMinorUnits(val: string): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100);
}

export function AccountDetailPage() {
  const { accountId } = useParams<{ accountId: string }>();

  const [account, setAccount] = useState<FinancialAccountDetail | null>(null);
  const [ledger, setLedger] = useState<AccountLedgerSummary | null>(null);
  const [transactions, setTransactions] = useState<FinancialTransactionItem[]>([]);
  const [members, setMembers] = useState<AccountMemberItem[]>([]);
  const [groupMembers, setGroupMembers] = useState<GroupMember[]>([]);
  const [roles, setRoles] = useState<RoleSummary[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [selectedTx, setSelectedTx] = useState<FinancialTransactionItem | null>(null);

  // Transaction form state
  const [txCategory, setTxCategory] = useState('CONTRIBUTION');
  const [txAmount, setTxAmount] = useState('');
  const [txPaymentMethod, setTxPaymentMethod] = useState('MPESA');
  const [txExtRef, setTxExtRef] = useState('');
  const [txDescription, setTxDescription] = useState('');
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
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
  const canManageMembers = account?.permissions.includes('MANAGE_MEMBERS') ?? false;
  const canClose = account?.permissions.includes('CLOSE_ACCOUNT') ?? false;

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

      if (acctData.permissions.includes('MANAGE_MEMBERS')) {
        const gMembers = await groupsApi.listMembers(acctData.groupId);
        setGroupMembers(gMembers);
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

  const totalDebitCents = lines
    .filter((l) => l.side === 'DEBIT')
    .reduce((acc, l) => acc + toMinorUnits(l.amount), 0);
  const totalCreditCents = lines
    .filter((l) => l.side === 'CREDIT')
    .reduce((acc, l) => acc + toMinorUnits(l.amount), 0);
  const linesBalanced = totalDebitCents > 0 && totalDebitCents === totalCreditCents;

  async function handleRecordTransaction(event: FormEvent) {
    event.preventDefault();
    if (!accountId) return;
    setError(null);
    setFeedback(null);

    if (!txAmount.trim() || !txDescription.trim()) {
      setError('Transaction amount and description are required.');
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
      setLines((prev) => prev.map((l) => ({ ...l, amount: '', memo: '' })));
      await loadAll();
      setFeedback(`Transaction ${created.transactionNumber} recorded (${created.status}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record transaction.');
    } finally {
      setSubmittingTx(false);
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

  async function handleDeactivateAccount() {
    if (!accountId) return;
    setError(null);
    setFeedback(null);
    try {
      await accountsApi.deactivate(accountId, 'CLOSED');
      await loadAll();
      setFeedback('Account closed. Historical ledger records remain preserved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to close account.');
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
          {canClose && account.status !== 'CLOSED' && (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => void handleDeactivateAccount()}
            >
              Close Account
            </button>
          )}
        </div>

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

            <div className="subcard">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Journal Lines</h3>
                  <p className="card-subtitle">
                    Debits: {(totalDebitCents / 100).toFixed(2)} · Credits:{' '}
                    {(totalCreditCents / 100).toFixed(2)} ·{' '}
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
                      {tx.currency} {Number(tx.amount).toFixed(2)}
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
              {selectedTx.reversalReason ? ` · Reversal Reason: ${selectedTx.reversalReason}` : ''}
            </p>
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
                        </tr>
                      </thead>
                      <tbody>
                        {entry.lines.map((line) => (
                          <tr key={line.id}>
                            <td>
                              {line.ledgerAccount.code} — {line.ledgerAccount.name}
                            </td>
                            <td>{Number(line.debitAmount).toFixed(2)}</td>
                            <td>{Number(line.creditAmount).toFixed(2)}</td>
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
    </div>
  );
}
