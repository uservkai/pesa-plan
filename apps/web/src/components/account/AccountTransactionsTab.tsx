import { useState, type FormEvent } from 'react';
import { ledgerApi } from '../../services/apiClient';
import type {
  AccountLedgerSummary,
  FinancialAccountDetail,
  FinancialTransactionItem,
} from '../../types/api';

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

const MANUAL_REFERENCE_PROVIDERS = new Set(['PROPOSED_JOURNAL', 'ADJUSTMENT_ORIGINAL_TX']);
const OPERATIONAL_CATEGORIES = new Set([
  'PLEDGE_FULFILMENT',
  'SHARE_PURCHASE',
  'SHARE_REDEMPTION',
  'LOAN_DISBURSEMENT',
  'LOAN_REPAYMENT',
  'INTEREST_INCOME',
  'DISTRIBUTION',
]);

export function getTransactionOrigin(tx: FinancialTransactionItem): {
  type: 'OPERATIONAL' | 'MANUAL';
  label: string;
} {
  const operationalRef = tx.references?.find((r) => !MANUAL_REFERENCE_PROVIDERS.has(r.provider));
  if (operationalRef) {
    return {
      type: 'OPERATIONAL',
      label: `Operational (${operationalRef.provider.replace(/_/g, ' ')})`,
    };
  }
  if (OPERATIONAL_CATEGORIES.has(tx.category)) {
    return {
      type: 'OPERATIONAL',
      label: `Operational (${tx.category.replace(/_/g, ' ')})`,
    };
  }
  return {
    type: 'MANUAL',
    label: tx.category === 'REVERSAL' ? 'Manual Reversal' : 'Manual Ledger',
  };
}

interface AccountTransactionsTabProps {
  account: FinancialAccountDetail;
  ledger: AccountLedgerSummary;
  transactions: FinancialTransactionItem[];
  canRecord: boolean;
  canManageTx: boolean;
  onReload: () => Promise<void>;
  onFeedback: (msg: string | null) => void;
  onError: (msg: string | null) => void;
}

export function AccountTransactionsTab({
  account,
  ledger,
  transactions,
  canRecord,
  canManageTx,
  onReload,
  onFeedback,
  onError,
}: AccountTransactionsTabProps) {
  const [selectedTx, setSelectedTx] = useState<FinancialTransactionItem | null>(null);
  const [originFilter, setOriginFilter] = useState<'ALL' | 'MANUAL' | 'OPERATIONAL'>('ALL');

  // Transaction form state
  const [txCategory, setTxCategory] = useState('CONTRIBUTION');
  const [txAmount, setTxAmount] = useState('');
  const [txPaymentMethod, setTxPaymentMethod] = useState('MPESA');
  const [txExtRef, setTxExtRef] = useState('');
  const [txDescription, setTxDescription] = useState('');
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [txReferenceId, setTxReferenceId] = useState('');
  const [postImmediately, setPostImmediately] = useState(true);
  const [lines, setLines] = useState<LineDraft[]>(() => {
    if (ledger.accounts.length < 2) {
      return [
        { ledgerAccountId: ledger.accounts[0]?.id ?? '', side: 'DEBIT', amount: '', memo: '' },
        { ledgerAccountId: ledger.accounts[0]?.id ?? '', side: 'CREDIT', amount: '', memo: '' },
      ];
    }
    const cashAcct = ledger.accounts.find((a) => a.code === '1000') ?? ledger.accounts[0];
    const incomeAcct = ledger.accounts.find((a) => a.code === '4000') ?? ledger.accounts[1];
    return [
      { ledgerAccountId: cashAcct.id, side: 'DEBIT', amount: '', memo: '' },
      { ledgerAccountId: incomeAcct.id, side: 'CREDIT', amount: '', memo: '' },
    ];
  });
  const [submittingTx, setSubmittingTx] = useState(false);

  const totalDebitUnits = lines
    .filter((l) => l.side === 'DEBIT')
    .reduce<bigint>((acc, l) => acc + (parseToMinorUnits(l.amount) ?? 0n), 0n);
  const totalCreditUnits = lines
    .filter((l) => l.side === 'CREDIT')
    .reduce<bigint>((acc, l) => acc + (parseToMinorUnits(l.amount) ?? 0n), 0n);
  const linesBalanced = totalDebitUnits > 0n && totalDebitUnits === totalCreditUnits;

  async function handleRecordTransaction(event: FormEvent) {
    event.preventDefault();
    onError(null);
    onFeedback(null);

    if (!txAmount.trim() || !txDescription.trim()) {
      onError('Transaction amount and description are required.');
      return;
    }

    const parsedTxAmount = parseToMinorUnits(txAmount);
    if (parsedTxAmount === null || parsedTxAmount <= 0n) {
      onError('Transaction amount must be a positive decimal with up to 4 decimal places.');
      return;
    }
    if (!linesBalanced) {
      onError('Journal lines must be balanced (total debits must equal total credits).');
      return;
    }
    if (totalDebitUnits !== parsedTxAmount) {
      onError('Journal line totals must match the transaction amount.');
      return;
    }

    setSubmittingTx(true);
    try {
      const created = await ledgerApi.createTransaction(account.id, {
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
      await onReload();
      onFeedback(`Transaction ${created.transactionNumber} recorded (${created.status}).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to record transaction.');
    } finally {
      setSubmittingTx(false);
    }
  }

  async function handleSubmitTransaction(transactionId: string) {
    onError(null);
    onFeedback(null);
    try {
      const submitted = await ledgerApi.submitTransaction(transactionId);
      await onReload();
      onFeedback(`Transaction ${submitted.transactionNumber} submitted for posting.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to submit transaction.');
    }
  }

  async function handlePostTransaction(transactionId: string) {
    onError(null);
    onFeedback(null);
    try {
      const posted = await ledgerApi.postTransaction(transactionId);
      await onReload();
      onFeedback(`Transaction ${posted.transactionNumber} posted to ledger.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to post transaction.');
    }
  }

  async function handleReverseTransaction(transactionId: string) {
    const reason = window.prompt('Enter reason for reversing this posted transaction:');
    if (!reason || reason.trim().length < 3) return;
    onError(null);
    onFeedback(null);
    try {
      const rev = await ledgerApi.reverseTransaction(transactionId, reason.trim());
      await onReload();
      onFeedback(`Reversal entry ${rev.transactionNumber} posted.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to reverse transaction.');
    }
  }

  const filteredTransactions = transactions.filter((tx) => {
    if (originFilter === 'ALL') return true;
    return getTransactionOrigin(tx).type === originFilter;
  });

  const manualCount = transactions.filter((tx) => getTransactionOrigin(tx).type === 'MANUAL').length;
  const operationalCount = transactions.length - manualCount;

  return (
    <div className="stack">
      {canRecord && account.status === 'ACTIVE' && (
        <section className="card">
          <h3 className="card-title">Record Manual Double-Entry Transaction</h3>
          <p className="card-subtitle">
            Every posted transaction requires balanced debit and credit journal lines. Operational
            product workflows (contributions, expenses, shares, loans, welfare) post automatically
            from their respective tabs.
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
                  <h4 className="card-title">Journal Lines</h4>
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
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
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
        <div className="card-header">
          <div>
            <h3 className="card-title">
              Transactions &amp; Journal History ({filteredTransactions.length})
            </h3>
            <p className="card-subtitle">
              Manual Ledger: {manualCount} · Operational Workflows: {operationalCount}
            </p>
          </div>
          <div className="action-row" role="group" aria-label="Filter transactions by origin">
            <button
              type="button"
              className={`btn btn-sm ${originFilter === 'ALL' ? '' : 'btn-secondary'}`}
              onClick={() => setOriginFilter('ALL')}
            >
              All ({transactions.length})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${originFilter === 'MANUAL' ? '' : 'btn-secondary'}`}
              onClick={() => setOriginFilter('MANUAL')}
            >
              Manual ({manualCount})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${originFilter === 'OPERATIONAL' ? '' : 'btn-secondary'}`}
              onClick={() => setOriginFilter('OPERATIONAL')}
            >
              Operational ({operationalCount})
            </button>
          </div>
        </div>

        {filteredTransactions.length === 0 ? (
          <p className="card-subtitle">No transactions match the selected filter.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Number</th>
                  <th>Date</th>
                  <th>Origin</th>
                  <th>Category</th>
                  <th>Description</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredTransactions.map((tx) => {
                  const origin = getTransactionOrigin(tx);
                  return (
                    <tr key={tx.id}>
                      <td>
                        <code>{tx.transactionNumber}</code>
                      </td>
                      <td>{new Date(tx.transactionDate).toLocaleDateString()}</td>
                      <td>
                        <span
                          className={`pill ${origin.type === 'OPERATIONAL' ? 'pill-info' : ''}`}
                        >
                          {origin.label}
                        </span>
                      </td>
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
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {selectedTx && (
          <div className="subcard">
            <h4 className="card-title">
              Transaction Details: {selectedTx.transactionNumber} ({selectedTx.status})
            </h4>
            <p className="card-subtitle">
              Origin: {getTransactionOrigin(selectedTx).label} · Recorded by{' '}
              {selectedTx.recordedBy.fullName}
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
        <h3 className="card-title">Chart of Accounts &amp; Derived Balances</h3>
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
    </div>
  );
}
