import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { savingsLendingApi } from '../../services/apiClient';
import type {
  LoanApplicationItem,
  LoanConfigurationItem,
  LoanItem,
  SavingsSummary,
} from '../../types/api';

interface SavingsLendingPanelProps {
  accountId: string;
  currency: string;
  permissions: string[];
  onLedgerUpdated: () => Promise<void>;
}

export function SavingsLendingPanel({
  accountId,
  currency,
  permissions,
  onLedgerUpdated,
}: SavingsLendingPanelProps) {
  const [savings, setSavings] = useState<SavingsSummary | null>(null);
  const [loanConfig, setLoanConfig] = useState<LoanConfigurationItem | null>(null);
  const [applications, setApplications] = useState<LoanApplicationItem[]>([]);
  const [loans, setLoans] = useState<LoanItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Savings form & withdrawal rules
  const [savAmount, setSavAmount] = useState('');
  const [savMethod, setSavMethod] = useState('MPESA');
  const [savRef, setSavRef] = useState('');
  const [allowWithdrawals, setAllowWithdrawals] = useState(true);
  const [minRemainingBalance, setMinRemainingBalance] = useState('0.00');
  const [expandedLoanId, setExpandedLoanId] = useState<string | null>(null);

  // Loan config form
  const [monthlyRate, setMonthlyRate] = useState('2.5');
  const [interestMethod, setInterestMethod] = useState('DECLINING_PRINCIPAL_SIMPLE');
  const [allocationMethod, setAllocationMethod] = useState('INTEREST_FIRST');

  // Loan application form
  const [reqAmount, setReqAmount] = useState('');
  const [reqPurpose, setReqPurpose] = useState('');
  const [reqMonths, setReqMonths] = useState('6');

  const canRecord = permissions.includes('RECORD_TRANSACTION');
  const canManageTx = permissions.includes('MANAGE_TRANSACTIONS');
  const canManageSettings = permissions.includes('MANAGE_ACCOUNT_SETTINGS');
  const canManageLoans = permissions.includes('MANAGE_LOANS');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [savData, cfgData, appList, loanList] = await Promise.all([
        savingsLendingApi.getSavings(accountId),
        savingsLendingApi.getLoanConfig(accountId),
        savingsLendingApi.listApplications(accountId),
        savingsLendingApi.listLoans(accountId),
      ]);
      setSavings(savData);
      setLoanConfig(cfgData);
      setApplications(appList);
      setLoans(loanList);
      if (savData.withdrawalRules) {
        setAllowWithdrawals(savData.withdrawalRules.allowWithdrawals);
        setMinRemainingBalance(savData.withdrawalRules.minRemainingBalance);
      }
      if (cfgData) {
        setMonthlyRate(cfgData.monthlyInterestRate);
        setInterestMethod(cfgData.interestMethod);
        setAllocationMethod(cfgData.repaymentAllocation);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load savings & lending data.');
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleDeposit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      await savingsLendingApi.depositSavings(accountId, {
        amount: savAmount.trim(),
        paymentMethod: savMethod,
        paymentReference: savRef.trim() || undefined,
      });
      setSavAmount('');
      setSavRef('');
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback('Savings deposit recorded and posted to ledger.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record savings deposit.');
    }
  }

  async function handleWithdraw() {
    if (!savAmount.trim()) {
      setError('Enter an amount in the savings form before withdrawing.');
      return;
    }
    setError(null);
    setFeedback(null);
    try {
      await savingsLendingApi.withdrawSavings(accountId, {
        amount: savAmount.trim(),
        paymentMethod: savMethod,
        paymentReference: savRef.trim() || undefined,
      });
      setSavAmount('');
      setSavRef('');
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback('Savings withdrawal recorded and posted to ledger.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to withdraw savings.');
    }
  }

  async function handleSaveWithdrawalRules(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      await savingsLendingApi.upsertSavingsConfig(accountId, {
        allowWithdrawals,
        minRemainingBalance: minRemainingBalance.trim(),
      });
      await loadData();
      setFeedback('Savings withdrawal rules updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update withdrawal rules.');
    }
  }

  async function handleSaveLoanConfig(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      await savingsLendingApi.upsertLoanConfig(accountId, {
        monthlyInterestRate: monthlyRate.trim(),
        interestMethod,
        repaymentAllocation: allocationMethod,
      });
      await loadData();
      setFeedback('Loan configuration saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save loan configuration.');
    }
  }

  async function handleApplyLoan(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      await savingsLendingApi.createApplication(accountId, {
        requestedAmount: reqAmount.trim(),
        purpose: reqPurpose.trim(),
        repaymentMonths: Number(reqMonths) || 6,
      });
      setReqAmount('');
      setReqPurpose('');
      await loadData();
      setFeedback('Loan application submitted (awaiting approval).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit loan application.');
    }
  }

  async function handleReviewApplication(applicationId: string, decision: 'APPROVED' | 'REJECTED') {
    setError(null);
    setFeedback(null);
    try {
      await savingsLendingApi.reviewApplication(accountId, applicationId, { decision });
      await loadData();
      setFeedback(`Loan application ${decision.toLowerCase()}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to review loan application.');
    }
  }

  async function handleDisburse(loanId: string) {
    setError(null);
    setFeedback(null);
    try {
      await savingsLendingApi.disburseLoan(accountId, loanId, { paymentMethod: 'MPESA' });
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback('Loan disbursed and posted to ledger.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to disburse loan.');
    }
  }

  async function handleAssessInterest(loanId: string) {
    setError(null);
    setFeedback(null);
    try {
      await savingsLendingApi.assessInterest(accountId, loanId);
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback('Monthly interest assessed and posted to ledger.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to assess interest.');
    }
  }

  async function handleRepay(loanId: string) {
    const amt = window.prompt('Enter repayment amount:');
    if (!amt || !amt.trim()) return;
    setError(null);
    setFeedback(null);
    try {
      await savingsLendingApi.recordRepayment(accountId, loanId, {
        amount: amt.trim(),
        paymentMethod: 'MPESA',
      });
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback('Loan repayment recorded and allocated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record repayment.');
    }
  }

  if (loading) {
    return <p className="status-banner status-loading">Loading savings and lending…</p>;
  }

  return (
    <section className="card">
      <h2 className="card-title">Savings &amp; Lending</h2>
      {feedback && <div className="status-banner status-success">{feedback}</div>}
      {error && (
        <div className="status-banner status-error" role="alert">
          {error}
        </div>
      )}

      {savings && (
        <dl className="metrics-grid">
          <div className="metric">
            <dt>Total Member Savings</dt>
            <dd>
              {currency} {savings.totalSavingsBalance}
            </dd>
          </div>
          <div className="metric">
            <dt>My Savings Balance</dt>
            <dd>
              {currency} {savings.mySavingsBalance}
            </dd>
          </div>
          <div className="metric">
            <dt>Monthly Interest Rate</dt>
            <dd>{loanConfig ? `${loanConfig.monthlyInterestRate}%` : 'Not configured'}</dd>
          </div>
          <div className="metric">
            <dt>Allocation Rule</dt>
            <dd>{loanConfig?.repaymentAllocation ?? 'INTEREST_FIRST'}</dd>
          </div>
        </dl>
      )}

      <div className="form-grid" style={{ marginTop: '1rem' }}>
        {canRecord && (
          <form className="form-stack subcard" onSubmit={handleDeposit}>
            <h3 className="card-title">Member Savings</h3>
            <div className="field">
              <label htmlFor="sav-amt">Amount ({currency})</label>
              <input
                id="sav-amt"
                type="text"
                value={savAmount}
                onChange={(e) => setSavAmount(e.target.value)}
                placeholder="2000.00"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="sav-method">Method</label>
              <select
                id="sav-method"
                value={savMethod}
                onChange={(e) => setSavMethod(e.target.value)}
              >
                <option value="MPESA">M-Pesa</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="CASH">Cash</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="sav-ref">Reference (optional)</label>
              <input
                id="sav-ref"
                type="text"
                value={savRef}
                onChange={(e) => setSavRef(e.target.value)}
              />
            </div>
            <div className="action-row">
              <button type="submit" className="btn btn-sm">
                Deposit Savings
              </button>
              {canManageTx && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handleWithdraw()}
                >
                  Withdraw
                </button>
              )}
            </div>
          </form>
        )}

        <form className="form-stack subcard" onSubmit={handleApplyLoan}>
          <h3 className="card-title">Apply for a Loan</h3>
          <div className="field">
            <label htmlFor="loan-req-amt">Requested Amount ({currency})</label>
            <input
              id="loan-req-amt"
              type="text"
              value={reqAmount}
              onChange={(e) => setReqAmount(e.target.value)}
              placeholder="15000.00"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="loan-req-months">Repayment Months</label>
            <input
              id="loan-req-months"
              type="number"
              min={1}
              max={60}
              value={reqMonths}
              onChange={(e) => setReqMonths(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="loan-req-purpose">Purpose</label>
            <input
              id="loan-req-purpose"
              type="text"
              value={reqPurpose}
              onChange={(e) => setReqPurpose(e.target.value)}
              placeholder="Working capital"
              required
            />
          </div>
          <button type="submit" className="btn btn-sm">
            Submit Loan Application
          </button>
        </form>
      </div>

      {canManageSettings && (
        <div className="form-grid" style={{ marginTop: '1rem' }}>
          <form className="form-stack subcard" onSubmit={handleSaveWithdrawalRules}>
            <h3 className="card-title">Savings Withdrawal Rules</h3>
            <div className="field">
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <input
                  type="checkbox"
                  checked={allowWithdrawals}
                  onChange={(e) => setAllowWithdrawals(e.target.checked)}
                />
                <span>Allow Member Withdrawals</span>
              </label>
            </div>
            <div className="field">
              <label htmlFor="sav-min-bal">Minimum Remaining Balance ({currency})</label>
              <input
                id="sav-min-bal"
                type="text"
                value={minRemainingBalance}
                onChange={(e) => setMinRemainingBalance(e.target.value)}
                required
              />
            </div>
            <div>
              <button type="submit" className="btn btn-sm">
                Save Withdrawal Rules
              </button>
            </div>
          </form>

          <form className="form-stack subcard" onSubmit={handleSaveLoanConfig}>
            <h3 className="card-title">Loan Interest &amp; Allocation Settings</h3>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="lc-rate">Monthly Interest Rate (%)</label>
                <input
                  id="lc-rate"
                  type="text"
                  value={monthlyRate}
                  onChange={(e) => setMonthlyRate(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="lc-method">Interest Method</label>
                <select
                  id="lc-method"
                  value={interestMethod}
                  onChange={(e) => setInterestMethod(e.target.value)}
                >
                  <option value="DECLINING_PRINCIPAL_SIMPLE">Declining Principal (Simple)</option>
                  <option value="FLAT_RATE">Flat Rate</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="lc-alloc">Repayment Allocation</label>
                <select
                  id="lc-alloc"
                  value={allocationMethod}
                  onChange={(e) => setAllocationMethod(e.target.value)}
                >
                  <option value="INTEREST_FIRST">Interest First</option>
                  <option value="PRINCIPAL_FIRST">Principal First</option>
                </select>
              </div>
            </div>
            <div>
              <button type="submit" className="btn btn-sm">
                Save Loan Settings
              </button>
            </div>
          </form>
        </div>
      )}

      {applications.length > 0 && (
        <>
          <h3 className="card-title" style={{ marginTop: '1.25rem' }}>
            Loan Applications ({applications.length})
          </h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Applicant</th>
                  <th>Amount</th>
                  <th>Months</th>
                  <th>Purpose</th>
                  <th>Status</th>
                  {canManageLoans && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {applications.map((app) => (
                  <tr key={app.id}>
                    <td>{app.applicant.fullName}</td>
                    <td>
                      {currency} {app.requestedAmount}
                    </td>
                    <td>{app.repaymentMonths}</td>
                    <td>{app.purpose}</td>
                    <td>
                      <span className="pill">{app.status}</span>
                    </td>
                    {canManageLoans && (
                      <td>
                        {app.status === 'PENDING' && (
                          <div className="action-row">
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => void handleReviewApplication(app.id, 'APPROVED')}
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() => void handleReviewApplication(app.id, 'REJECTED')}
                            >
                              Reject
                            </button>
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {loans.length > 0 && (
        <>
          <h3 className="card-title" style={{ marginTop: '1.25rem' }}>
            Loans &amp; Repayments ({loans.length})
          </h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Borrower</th>
                  <th>Principal</th>
                  <th>Outstanding Principal</th>
                  <th>Outstanding Interest</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loans.map((loan) => (
                  <tr key={loan.id}>
                    <td>{loan.borrower.fullName}</td>
                    <td>
                      {currency} {loan.principalAmount}
                    </td>
                    <td>
                      {currency} {loan.outstandingPrincipal}
                    </td>
                    <td>
                      {currency} {loan.outstandingInterest}
                    </td>
                    <td>
                      <span className="pill">
                        {loan.disbursedAt ? loan.status : 'APPROVED (UNDISBURSED)'}
                      </span>
                    </td>
                    <td>
                      <div className="action-row">
                        {canManageLoans && canManageTx && !loan.disbursedAt && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => void handleDisburse(loan.id)}
                          >
                            Disburse
                          </button>
                        )}
                        {canManageLoans && loan.disbursedAt && loan.status !== 'PAID_OFF' && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => void handleAssessInterest(loan.id)}
                          >
                            Assess Interest
                          </button>
                        )}
                        {canManageTx && loan.disbursedAt && loan.status !== 'PAID_OFF' && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => void handleRepay(loan.id)}
                          >
                            Record Repayment
                          </button>
                        )}
                        {loan.schedules.length > 0 && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() =>
                              setExpandedLoanId((prev) => (prev === loan.id ? null : loan.id))
                            }
                          >
                            {expandedLoanId === loan.id ? 'Hide Schedule' : 'Schedule'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {expandedLoanId && (
            <div className="subcard" style={{ marginTop: '0.75rem' }}>
              <h4 className="card-title">Repayment Schedule</h4>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Due Date</th>
                      <th>Expected Principal</th>
                      <th>Expected Interest</th>
                      <th>Paid Principal / Interest</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(loans.find((l) => l.id === expandedLoanId)?.schedules ?? []).map((s) => (
                      <tr key={s.id}>
                        <td>{s.installmentNumber}</td>
                        <td>{s.dueDate.slice(0, 10)}</td>
                        <td>
                          {currency} {s.expectedPrincipal}
                        </td>
                        <td>
                          {currency} {s.expectedInterest}
                        </td>
                        <td>
                          {currency} {s.paidPrincipal} / {s.paidInterest}
                        </td>
                        <td>
                          <span className="pill">{s.status}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
