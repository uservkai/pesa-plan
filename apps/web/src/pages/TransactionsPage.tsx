import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { accountsApi, ledgerApi } from '../services/apiClient';
import type {
  AccountLedgerSummary,
  FinancialAccountDetail,
  FinancialAccountSummary,
  FinancialTransactionItem,
} from '../types/api';

const SCALE = 10000n;

function formatMoneyDisplay(val: string): string {
  const trimmed = val.trim();
  if (!/^\d+(\.\d{1,4})?$/.test(trimmed)) return val;
  const [whole, frac = ''] = trimmed.split('.');
  const paddedFrac = frac.padEnd(4, '0');
  const units = BigInt(whole) * SCALE + BigInt(paddedFrac);
  const w = units / SCALE;
  const f = (units % SCALE).toString().padStart(4, '0');
  const trimmedFrac = f.slice(0, 2);
  const extra = f.slice(2);
  return extra === '00' ? `${w}.${trimmedFrac}` : `${w}.${f}`;
}

export function TransactionsPage() {
  const { activeGroup } = useAuth();

  const [accounts, setAccounts] = useState<FinancialAccountSummary[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [accountDetail, setAccountDetail] = useState<FinancialAccountDetail | null>(null);
  const [ledger, setLedger] = useState<AccountLedgerSummary | null>(null);
  const [transactions, setTransactions] = useState<FinancialTransactionItem[]>([]);
  const [selectedTx, setSelectedTx] = useState<FinancialTransactionItem | null>(null);

  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [loadingLedger, setLoadingLedger] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadAccounts = useCallback(async () => {
    if (!activeGroup) {
      setAccounts([]);
      setSelectedAccountId('');
      return;
    }
    setLoadingAccounts(true);
    setError(null);
    try {
      const list = await accountsApi.listByGroup(activeGroup.id);
      setAccounts(list);
      setSelectedAccountId((prev) => {
        if (prev && list.some((a) => a.id === prev)) return prev;
        return list[0]?.id ?? '';
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load financial accounts.');
    } finally {
      setLoadingAccounts(false);
    }
  }, [activeGroup]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const loadLedgerForAccount = useCallback(async (accountId: string) => {
    if (!accountId) {
      setAccountDetail(null);
      setLedger(null);
      setTransactions([]);
      setSelectedTx(null);
      return;
    }
    setLoadingLedger(true);
    setError(null);
    setSelectedTx(null);
    try {
      const [detail, ledgerSummary, txList] = await Promise.all([
        accountsApi.getDetails(accountId),
        ledgerApi.getLedgerSummary(accountId),
        ledgerApi.listTransactions(accountId),
      ]);
      setAccountDetail(detail);
      setLedger(ledgerSummary);
      setTransactions(txList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load account ledger.');
      setAccountDetail(null);
      setLedger(null);
      setTransactions([]);
    } finally {
      setLoadingLedger(false);
    }
  }, []);

  useEffect(() => {
    void loadLedgerForAccount(selectedAccountId);
  }, [selectedAccountId, loadLedgerForAccount]);

  const canRecord = accountDetail?.permissions.includes('RECORD_TRANSACTION') ?? false;
  const canManageTx = accountDetail?.permissions.includes('MANAGE_TRANSACTIONS') ?? false;

  async function handleSubmitTransaction(txId: string) {
    if (!selectedAccountId) return;
    setError(null);
    setFeedback(null);
    try {
      await ledgerApi.submitTransaction(txId);
      await loadLedgerForAccount(selectedAccountId);
      setFeedback('Transaction submitted for approval.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit transaction.');
    }
  }

  async function handlePostTransaction(txId: string) {
    if (!selectedAccountId) return;
    setError(null);
    setFeedback(null);
    try {
      await ledgerApi.postTransaction(txId);
      await loadLedgerForAccount(selectedAccountId);
      setFeedback('Transaction posted to immutable double-entry ledger.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post transaction.');
    }
  }

  async function handleReverseTransaction(txId: string) {
    if (!selectedAccountId) return;
    const reason = window.prompt('Enter reason for reversing this posted transaction:');
    if (!reason || reason.trim().length < 3) return;
    setError(null);
    setFeedback(null);
    try {
      await ledgerApi.reverseTransaction(txId, reason.trim());
      await loadLedgerForAccount(selectedAccountId);
      setFeedback('Reversal transaction created and posted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reverse transaction.');
    }
  }

  if (!activeGroup) {
    return (
      <section className="card">
        <h2 className="card-title">Transactions &amp; Double-Entry Ledger</h2>
        <p className="body-copy">
          Select or create a group first to view financial account ledgers and transactions.
        </p>
        <div style={{ marginTop: '1rem' }}>
          <Link to="/groups" className="btn">
            Go to Groups
          </Link>
        </div>
      </section>
    );
  }

  const currency = accountDetail?.currency ?? activeGroup.currency;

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
            <h2 className="card-title">Transactions &amp; Double-Entry Ledger</h2>
            <p className="card-subtitle">
              Active group: <strong>{activeGroup.name}</strong> ({activeGroup.currency})
            </p>
          </div>
          {accounts.length > 0 && (
            <div className="action-row">
              <div className="field" style={{ minWidth: '220px' }}>
                <label htmlFor="tx-account-select">Financial Account</label>
                <select
                  id="tx-account-select"
                  aria-label="Select financial account"
                  value={selectedAccountId}
                  onChange={(e) => setSelectedAccountId(e.target.value)}
                >
                  {accounts.map((acct) => (
                    <option key={acct.id} value={acct.id}>
                      {acct.name} ({acct.accountType.replace(/_/g, ' ')})
                    </option>
                  ))}
                </select>
              </div>
              {selectedAccountId && (
                <Link to={`/accounts/${selectedAccountId}`} className="btn btn-secondary btn-sm">
                  Open Account Workspace
                </Link>
              )}
            </div>
          )}
        </div>

        {loadingAccounts || loadingLedger ? (
          <p className="status-banner status-loading">Loading ledger summary and transactions…</p>
        ) : accounts.length === 0 ? (
          <div>
            <p className="body-copy">No financial accounts exist in this group yet.</p>
            <div style={{ marginTop: '0.75rem' }}>
              <Link to="/accounts" className="btn btn-sm">
                Create Financial Account
              </Link>
            </div>
          </div>
        ) : ledger ? (
          <dl className="metrics-grid">
            <div className="metric">
              <dt>Recorded Balance</dt>
              <dd>
                {currency} {ledger.recordedBalance}
              </dd>
            </div>
            <div className="metric">
              <dt>Total Posted Debits</dt>
              <dd>
                {currency} {ledger.totalDebits}
              </dd>
            </div>
            <div className="metric">
              <dt>Total Posted Credits</dt>
              <dd>
                {currency} {ledger.totalCredits}
              </dd>
            </div>
            <div className="metric">
              <dt>Ledger Integrity</dt>
              <dd className={ledger.isBalanced ? 'text-ok' : 'text-warn'}>
                {ledger.isBalanced ? 'BALANCED' : 'UNBALANCED'}
              </dd>
            </div>
          </dl>
        ) : null}
      </section>

      {selectedAccountId && !loadingLedger && ledger && (
        <section className="card">
          <h2 className="card-title">Transactions &amp; Journal History ({transactions.length})</h2>
          {transactions.length === 0 ? (
            <p className="card-subtitle">No transactions recorded for this account yet.</p>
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
            <div className="subcard" style={{ marginTop: '1rem' }}>
              <h3 className="card-title">
                Transaction Details: {selectedTx.transactionNumber} ({selectedTx.status})
              </h3>
              <p className="card-subtitle">
                Recorded by {selectedTx.recordedBy.fullName}
                {selectedTx.approvedBy
                  ? ` · Approved/Posted by ${selectedTx.approvedBy.fullName}`
                  : ''}
                {selectedTx.reversalOf
                  ? ` · Reverses ${selectedTx.reversalOf.transactionNumber}`
                  : ''}
                {selectedTx.reversedByTransactions && selectedTx.reversedByTransactions.length > 0
                  ? ` · Reversed by ${selectedTx.reversedByTransactions.map((r) => r.transactionNumber).join(', ')}`
                  : ''}
                {selectedTx.reversalReason
                  ? ` · Reversal Reason: ${selectedTx.reversalReason}`
                  : ''}
              </p>
              {selectedTx.journalEntries.map((je) => (
                <div key={je.id} className="table-wrap" style={{ marginTop: '0.75rem' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Account</th>
                        <th>Debit</th>
                        <th>Credit</th>
                        <th>Memo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {je.lines.map((line) => (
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
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
