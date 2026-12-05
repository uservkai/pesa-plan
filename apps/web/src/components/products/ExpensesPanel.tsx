import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { expensesApi } from '../../services/apiClient';
import type { ExpenseApprovalRule, ExpenseItem } from '../../types/api';

interface ExpensesPanelProps {
  accountId: string;
  currency: string;
  permissions: string[];
  onLedgerUpdated: () => Promise<void>;
}

export function ExpensesPanel({
  accountId,
  currency,
  permissions,
  onLedgerUpdated,
}: ExpensesPanelProps) {
  const [expenses, setExpenses] = useState<ExpenseItem[]>([]);
  const [rule, setRule] = useState<ExpenseApprovalRule | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Operations');
  const [payee, setPayee] = useState('');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [reqApprovals, setReqApprovals] = useState('1');
  const [allowSelfApproval, setAllowSelfApproval] = useState(false);

  const canRecordExpense = permissions.includes('RECORD_EXPENSE');
  const canApprove = permissions.includes('APPROVE_EXPENSE');
  const canPay = permissions.includes('MANAGE_TRANSACTIONS');
  const canManageSettings = permissions.includes('MANAGE_ACCOUNT_SETTINGS');

  const loadExpenses = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [list, ruleData] = await Promise.all([
        expensesApi.list(accountId),
        expensesApi.getApprovalRule(accountId),
      ]);
      setExpenses(list);
      setRule(ruleData);
      setReqApprovals(String(ruleData.requiredApprovals));
      setAllowSelfApproval(ruleData.allowSelfApproval);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load expenses.');
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => {
    void loadExpenses();
  }, [loadExpenses]);

  async function handleSaveRule(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      await expensesApi.upsertApprovalRule(accountId, {
        requiredApprovals: Math.max(1, Number(reqApprovals) || 1),
        allowSelfApproval,
      });
      await loadExpenses();
      setFeedback('Expense approval rules updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update approval rules.');
    }
  }

  async function handleSubmitExpense(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      await expensesApi.create(accountId, {
        title: title.trim(),
        category: category.trim(),
        payee: payee.trim(),
        amount: amount.trim(),
        description: description.trim(),
      });
      setTitle('');
      setPayee('');
      setAmount('');
      setDescription('');
      await loadExpenses();
      setFeedback('Expense request submitted for approval.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit expense.');
    }
  }

  async function handleDecide(expenseId: string, decision: 'APPROVED' | 'REJECTED') {
    setError(null);
    setFeedback(null);
    try {
      await expensesApi.decide(accountId, expenseId, { decision });
      await loadExpenses();
      setFeedback(`Expense decision recorded: ${decision}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record decision.');
    }
  }

  async function handlePay(expenseId: string) {
    const ref = window.prompt('Enter payment/disbursement reference (e.g. MPESA-PAY-001):');
    if (!ref || !ref.trim()) return;
    setError(null);
    setFeedback(null);
    try {
      await expensesApi.pay(accountId, expenseId, {
        paymentMethod: 'MPESA',
        paymentReference: ref.trim(),
      });
      await Promise.all([loadExpenses(), onLedgerUpdated()]);
      setFeedback('Expense paid and posted to double-entry ledger.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to pay expense.');
    }
  }

  if (loading) {
    return <p className="status-banner status-loading">Loading expenses…</p>;
  }

  return (
    <section className="card">
      <div className="card-header">
        <div>
          <h2 className="card-title">Expenses &amp; Disbursements ({expenses.length})</h2>
          <p className="card-subtitle">
            Required approvals: {rule?.requiredApprovals ?? 1} · Self-approval:{' '}
            {rule?.allowSelfApproval ? 'Allowed' : 'Disabled'} · Approved expenses remain unpaid
            until disbursed through the ledger.
          </p>
        </div>
      </div>

      {feedback && <div className="status-banner status-success">{feedback}</div>}
      {error && (
        <div className="status-banner status-error" role="alert">
          {error}
        </div>
      )}

      {canManageSettings && (
        <form className="form-stack subcard" onSubmit={handleSaveRule} style={{ marginBottom: '0.75rem' }}>
          <h3 className="card-title">Expense Approval Rules</h3>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="exp-rule-req">Required Approvals</label>
              <input
                id="exp-rule-req"
                type="number"
                min={1}
                max={10}
                value={reqApprovals}
                onChange={(e) => setReqApprovals(e.target.value)}
                required
              />
            </div>
            <div className="field" style={{ justifyContent: 'center' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <input
                  type="checkbox"
                  checked={allowSelfApproval}
                  onChange={(e) => setAllowSelfApproval(e.target.checked)}
                />
                <span>Allow Self-Approval</span>
              </label>
            </div>
          </div>
          <div>
            <button type="submit" className="btn btn-sm">
              Save Approval Rules
            </button>
          </div>
        </form>
      )}

      {canRecordExpense && (
        <form className="form-stack subcard" onSubmit={handleSubmitExpense}>
          <h3 className="card-title">Submit Expense Request</h3>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="exp-title">Title</label>
              <input
                id="exp-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Hospital deposit"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="exp-payee">Payee</label>
              <input
                id="exp-payee"
                type="text"
                value={payee}
                onChange={(e) => setPayee(e.target.value)}
                placeholder="Kenyatta National Hospital"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="exp-cat">Category</label>
              <input
                id="exp-cat"
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="exp-amt">Amount ({currency})</label>
              <input
                id="exp-amt"
                type="text"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="5000.00"
                required
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor="exp-desc">Purpose &amp; Supporting Details</label>
            <input
              id="exp-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Invoice #INV-104"
              required
            />
          </div>
          <div>
            <button type="submit" className="btn btn-sm">
              Submit Expense Request
            </button>
          </div>
        </form>
      )}

      {expenses.length === 0 ? (
        <p className="card-subtitle" style={{ marginTop: '0.75rem' }}>
          No expense requests submitted yet.
        </p>
      ) : (
        <div className="table-wrap" style={{ marginTop: '0.75rem' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Title &amp; Payee</th>
                <th>Amount</th>
                <th>Submitted By</th>
                <th>Status</th>
                <th>Payment Ref</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {expenses.map((exp) => (
                <tr key={exp.id}>
                  <td>
                    <strong>{exp.title}</strong>
                    <div className="card-subtitle">{exp.payee}</div>
                  </td>
                  <td>
                    {exp.currency} {exp.amount}
                  </td>
                  <td>{exp.submittedBy.fullName}</td>
                  <td>
                    <span className="pill">{exp.status}</span>
                  </td>
                  <td>{exp.paymentReference ?? '—'}</td>
                  <td>
                    <div className="action-row">
                      {canApprove && exp.status === 'PENDING_APPROVAL' && (
                        <>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => void handleDecide(exp.id, 'APPROVED')}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => void handleDecide(exp.id, 'REJECTED')}
                          >
                            Reject
                          </button>
                        </>
                      )}
                      {canPay && exp.status === 'APPROVED' && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => void handlePay(exp.id)}
                        >
                          Pay &amp; Post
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
    </section>
  );
}
