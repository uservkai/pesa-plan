import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { savingsLendingApi } from '../../services/apiClient';
import type {
  AccountStatus,
  LoanApplicationItem,
  LoanConfigResponse,
  LoanConfigurationItem,
  LoanItem,
  SavingsSummary,
  SharePoolPosition,
} from '../../types/api';
import { createIdempotencyKey } from '../../utils/idempotency';

interface SavingsLendingPanelProps {
  accountId: string;
  currency: string;
  accountStatus?: AccountStatus;
  permissions: string[];
  onLedgerUpdated: () => Promise<void>;
}

export function SavingsLendingPanel({
  accountId,
  currency,
  accountStatus = 'ACTIVE',
  permissions,
  onLedgerUpdated,
}: SavingsLendingPanelProps) {
  const [savings, setSavings] = useState<SavingsSummary | null>(null);
  const [loanConfig, setLoanConfig] = useState<LoanConfigurationItem | null>(null);
  const [eligiblePools, setEligiblePools] = useState<
    Array<{ id: string; name: string; currency: string; status: string }>
  >([]);
  const [poolPosition, setPoolPosition] = useState<SharePoolPosition | null>(null);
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

  // Loan config & eligibility form
  const [fundingAccountId, setFundingAccountId] = useState('');
  const [monthlyRate, setMonthlyRate] = useState('2.5');
  const [interestMethod, setInterestMethod] = useState('DECLINING_PRINCIPAL_SIMPLE');
  const [allocationMethod, setAllocationMethod] = useState('INTEREST_FIRST');
  const [minSharesRequired, setMinSharesRequired] = useState('0');
  const [maxLoanAmount, setMaxLoanAmount] = useState('');
  const [maxLoanToShareRatio, setMaxLoanToShareRatio] = useState('');
  const [maxRepaymentMonths, setMaxRepaymentMonths] = useState('24');
  const [blockIfArrears, setBlockIfArrears] = useState(true);
  const [blockIfExistingLoan, setBlockIfExistingLoan] = useState(false);

  // Loan application form
  const [reqAmount, setReqAmount] = useState('');
  const [reqPurpose, setReqPurpose] = useState('');
  const [reqMonths, setReqMonths] = useState('6');
  const [reqSupport, setReqSupport] = useState('');
  const [savIdempotencyKey, setSavIdempotencyKey] = useState(() => createIdempotencyKey());
  const [submittingSav, setSubmittingSav] = useState(false);
  const [submittingLoanApp, setSubmittingLoanApp] = useState(false);
  const [savingRules, setSavingRules] = useState(false);
  const [savingLoanCfg, setSavingLoanCfg] = useState(false);
  const [busyLoanId, setBusyLoanId] = useState<string | null>(null);

  const isAccountActive = accountStatus === 'ACTIVE';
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
      const resolvedCfg: LoanConfigurationItem | null =
        cfgData && 'configuration' in cfgData
          ? (cfgData as LoanConfigResponse).configuration
          : (cfgData as LoanConfigurationItem | null);
      const resolvedPools =
        cfgData && 'eligibleFundingAccounts' in cfgData
          ? (cfgData as LoanConfigResponse).eligibleFundingAccounts
          : [];
      const resolvedPoolPos =
        cfgData && 'poolPosition' in cfgData
          ? (cfgData as LoanConfigResponse).poolPosition
          : null;

      setSavings(savData);
      setLoanConfig(resolvedCfg);
      setEligiblePools(resolvedPools);
      setPoolPosition(resolvedPoolPos);
      setApplications(appList);
      setLoans(loanList);
      if (savData.withdrawalRules) {
        setAllowWithdrawals(savData.withdrawalRules.allowWithdrawals);
        setMinRemainingBalance(savData.withdrawalRules.minRemainingBalance);
      }
      if (resolvedCfg) {
        setFundingAccountId(resolvedCfg.fundingAccountId ?? '');
        setMonthlyRate(resolvedCfg.monthlyInterestRate);
        setInterestMethod(resolvedCfg.interestMethod);
        setAllocationMethod(resolvedCfg.repaymentAllocation);
        if (resolvedCfg.minSharesRequired !== undefined) {
          setMinSharesRequired(String(resolvedCfg.minSharesRequired));
        }
        setMaxLoanAmount(resolvedCfg.maxLoanAmount ?? '');
        setMaxLoanToShareRatio(resolvedCfg.maxLoanToShareRatio ?? '');
        if (resolvedCfg.maxRepaymentMonths !== undefined) {
          setMaxRepaymentMonths(String(resolvedCfg.maxRepaymentMonths));
        }
        if (resolvedCfg.blockIfArrears !== undefined) {
          setBlockIfArrears(resolvedCfg.blockIfArrears);
        }
        if (resolvedCfg.blockIfExistingLoan !== undefined) {
          setBlockIfExistingLoan(resolvedCfg.blockIfExistingLoan);
        }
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
    if (submittingSav || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setSubmittingSav(true);
    try {
      await savingsLendingApi.depositSavings(accountId, {
        amount: savAmount.trim(),
        paymentMethod: savMethod,
        paymentReference: savRef.trim() || undefined,
        idempotencyKey: savIdempotencyKey,
      });
      setSavAmount('');
      setSavRef('');
      setSavIdempotencyKey(createIdempotencyKey());
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback('Savings deposit recorded and posted to ledger.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record savings deposit.');
    } finally {
      setSubmittingSav(false);
    }
  }

  async function handleWithdraw() {
    if (submittingSav || !isAccountActive) return;
    if (!savAmount.trim()) {
      setError('Enter an amount in the savings form before withdrawing.');
      return;
    }
    setError(null);
    setFeedback(null);
    setSubmittingSav(true);
    try {
      await savingsLendingApi.withdrawSavings(accountId, {
        amount: savAmount.trim(),
        paymentMethod: savMethod,
        paymentReference: savRef.trim() || undefined,
        idempotencyKey: savIdempotencyKey,
      });
      setSavAmount('');
      setSavRef('');
      setSavIdempotencyKey(createIdempotencyKey());
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback('Savings withdrawal recorded and posted to ledger.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to withdraw savings.');
    } finally {
      setSubmittingSav(false);
    }
  }

  async function handleSaveWithdrawalRules(event: FormEvent) {
    event.preventDefault();
    if (savingRules || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setSavingRules(true);
    try {
      await savingsLendingApi.upsertSavingsConfig(accountId, {
        allowWithdrawals,
        minRemainingBalance: minRemainingBalance.trim(),
      });
      await loadData();
      setFeedback('Savings withdrawal rules updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update withdrawal rules.');
    } finally {
      setSavingRules(false);
    }
  }

  async function handleSaveLoanConfig(event: FormEvent) {
    event.preventDefault();
    if (savingLoanCfg || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setSavingLoanCfg(true);
    try {
      await savingsLendingApi.upsertLoanConfig(accountId, {
        fundingAccountId: fundingAccountId || null,
        monthlyInterestRate: monthlyRate.trim(),
        interestMethod,
        repaymentAllocation: allocationMethod,
        minSharesRequired: Number(minSharesRequired) || 0,
        maxLoanAmount: maxLoanAmount.trim() || null,
        maxLoanToShareRatio: maxLoanToShareRatio.trim() || null,
        maxRepaymentMonths: Number(maxRepaymentMonths) || 24,
        blockIfArrears,
        blockIfExistingLoan,
      });
      await loadData();
      setFeedback('Loan configuration saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save loan configuration.');
    } finally {
      setSavingLoanCfg(false);
    }
  }

  async function handleApplyLoan(event: FormEvent) {
    event.preventDefault();
    if (submittingLoanApp || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setSubmittingLoanApp(true);
    try {
      await savingsLendingApi.createApplication(accountId, {
        requestedAmount: reqAmount.trim(),
        purpose: reqPurpose.trim(),
        repaymentMonths: Number(reqMonths) || 6,
        supportingInfo: reqSupport.trim() || undefined,
      });
      setReqAmount('');
      setReqPurpose('');
      setReqSupport('');
      await loadData();
      setFeedback('Loan application submitted (awaiting approval).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit loan application.');
    } finally {
      setSubmittingLoanApp(false);
    }
  }

  async function handleReviewApplication(applicationId: string, decision: 'APPROVED' | 'REJECTED') {
    if (busyLoanId || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setBusyLoanId(applicationId);
    try {
      await savingsLendingApi.reviewApplication(accountId, applicationId, { decision });
      await loadData();
      setFeedback(`Loan application ${decision.toLowerCase()}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to review loan application.');
    } finally {
      setBusyLoanId(null);
    }
  }

  async function handleDisburse(loanId: string) {
    if (busyLoanId || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setBusyLoanId(loanId);
    try {
      await savingsLendingApi.disburseLoan(accountId, loanId, {
        paymentMethod: 'MPESA',
        idempotencyKey: createIdempotencyKey(),
      });
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback('Loan disbursed and posted to ledger.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to disburse loan.');
    } finally {
      setBusyLoanId(null);
    }
  }

  async function handleAssessInterest(loanId: string) {
    if (busyLoanId || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setBusyLoanId(loanId);
    try {
      await savingsLendingApi.assessInterest(accountId, loanId, createIdempotencyKey());
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback('Monthly interest assessed and posted to ledger.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to assess interest.');
    } finally {
      setBusyLoanId(null);
    }
  }

  async function handleRepay(loanId: string) {
    if (busyLoanId || !isAccountActive) return;
    const amt = window.prompt('Enter repayment amount:');
    if (!amt || !amt.trim()) return;
    setError(null);
    setFeedback(null);
    setBusyLoanId(loanId);
    try {
      await savingsLendingApi.recordRepayment(accountId, loanId, {
        amount: amt.trim(),
        paymentMethod: 'MPESA',
        idempotencyKey: createIdempotencyKey(),
      });
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback('Loan repayment recorded and allocated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record repayment.');
    } finally {
      setBusyLoanId(null);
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
          {loanConfig?.fundingAccount && (
            <div className="metric">
              <dt>Loan Funding Source</dt>
              <dd>{loanConfig.fundingAccount.name}</dd>
            </div>
          )}
          {poolPosition && (
            <>
              <div className="metric">
                <dt>Pool Cash Available</dt>
                <dd>
                  {currency} {poolPosition.cashAvailable}
                </dd>
              </div>
              <div className="metric">
                <dt>Pool Available for New Loans</dt>
                <dd>
                  {currency} {poolPosition.availableForNewLoans}
                </dd>
              </div>
              <div className="metric">
                <dt>Required Liquidity Reserve</dt>
                <dd>
                  {currency} {poolPosition.requiredReserves}
                </dd>
              </div>
            </>
          )}
        </dl>
      )}

      {isAccountActive && (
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
                onChange={(e) => {
                  setSavAmount(e.target.value);
                  setSavIdempotencyKey(createIdempotencyKey());
                }}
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
              <button type="submit" className="btn btn-sm" disabled={submittingSav}>
                {submittingSav ? 'Processing…' : 'Deposit Savings'}
              </button>
              {canManageTx && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={submittingSav}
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
          <div className="field">
            <label htmlFor="loan-req-support">Supporting Information (Optional)</label>
            <input
              id="loan-req-support"
              type="text"
              value={reqSupport}
              onChange={(e) => setReqSupport(e.target.value)}
              placeholder="Repayment plan or collateral notes"
            />
          </div>
          <button type="submit" className="btn btn-sm" disabled={submittingLoanApp}>
            {submittingLoanApp ? 'Submitting…' : 'Submit Loan Application'}
          </button>
        </form>
        </div>
      )}

      {canManageSettings && isAccountActive && (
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
              <button type="submit" className="btn btn-sm" disabled={savingRules}>
                {savingRules ? 'Saving…' : 'Save Withdrawal Rules'}
              </button>
            </div>
          </form>

          <form className="form-stack subcard" onSubmit={handleSaveLoanConfig}>
            <h3 className="card-title">Loan Interest, Funding Source &amp; Eligibility Policy</h3>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="lc-funding">Loan Funding Source (Share-Based Savings Pool)</label>
                <select
                  id="lc-funding"
                  value={fundingAccountId}
                  onChange={(e) => setFundingAccountId(e.target.value)}
                >
                  <option value="">Standalone (Savings &amp; Loans Own Cash)</option>
                  {eligiblePools.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.currency})
                    </option>
                  ))}
                </select>
              </div>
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
              <div className="field">
                <label htmlFor="lc-min-shares">Minimum Shares Required</label>
                <input
                  id="lc-min-shares"
                  type="number"
                  min={0}
                  value={minSharesRequired}
                  onChange={(e) => setMinSharesRequired(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="lc-max-amt">Maximum Loan Amount ({currency})</label>
                <input
                  id="lc-max-amt"
                  type="text"
                  value={maxLoanAmount}
                  onChange={(e) => setMaxLoanAmount(e.target.value)}
                  placeholder="Optional cap"
                />
              </div>
              <div className="field">
                <label htmlFor="lc-ratio">Max Loan-to-Share Ratio (e.g. 3.0)</label>
                <input
                  id="lc-ratio"
                  type="text"
                  value={maxLoanToShareRatio}
                  onChange={(e) => setMaxLoanToShareRatio(e.target.value)}
                  placeholder="Optional multiplier"
                />
              </div>
              <div className="field">
                <label htmlFor="lc-max-months">Max Repayment Months</label>
                <input
                  id="lc-max-months"
                  type="number"
                  min={1}
                  max={120}
                  value={maxRepaymentMonths}
                  onChange={(e) => setMaxRepaymentMonths(e.target.value)}
                />
              </div>
              <div className="field" style={{ justifyContent: 'center' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <input
                    type="checkbox"
                    checked={blockIfArrears}
                    onChange={(e) => setBlockIfArrears(e.target.checked)}
                  />
                  <span>Block if Member Has Contribution Arrears</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <input
                    type="checkbox"
                    checked={blockIfExistingLoan}
                    onChange={(e) => setBlockIfExistingLoan(e.target.checked)}
                  />
                  <span>Block if Member Has Active Loan</span>
                </label>
              </div>
            </div>
            <div>
              <button type="submit" className="btn btn-sm" disabled={savingLoanCfg}>
                {savingLoanCfg ? 'Saving…' : 'Save Loan Settings'}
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
                        {app.status === 'PENDING' && isAccountActive && (
                          <div className="action-row">
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={busyLoanId === app.id}
                              onClick={() => void handleReviewApplication(app.id, 'APPROVED')}
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              disabled={busyLoanId === app.id}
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
                        {canManageLoans && canManageTx && !loan.disbursedAt && isAccountActive && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={busyLoanId === loan.id}
                            onClick={() => void handleDisburse(loan.id)}
                          >
                            Disburse
                          </button>
                        )}
                        {canManageLoans &&
                          loan.disbursedAt &&
                          loan.status !== 'PAID_OFF' &&
                          isAccountActive && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={busyLoanId === loan.id}
                              onClick={() => void handleAssessInterest(loan.id)}
                            >
                              Assess Interest
                            </button>
                          )}
                        {canManageTx &&
                          loan.disbursedAt &&
                          loan.status !== 'PAID_OFF' &&
                          isAccountActive && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={busyLoanId === loan.id}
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
