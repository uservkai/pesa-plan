import type {
  AccountLedgerSummary,
  FinancialAccountDetail,
  FinancialIntegrityReport,
  FundraisingSummary,
  LoanConfigurationItem,
  LoanItem,
  ReconciliationSessionItem,
  SavingsSummary,
  ShareSummary,
  WelfareSummary,
} from '../../types/api';

export interface ProductOverviewData {
  fundraising?: FundraisingSummary | null;
  shares?: ShareSummary | null;
  savings?: SavingsSummary | null;
  loanConfig?: LoanConfigurationItem | null;
  loans?: LoanItem[];
  welfare?: WelfareSummary | null;
}

interface AccountOverviewTabProps {
  account: FinancialAccountDetail;
  ledger: AccountLedgerSummary;
  integrityReport: FinancialIntegrityReport | null;
  reconciliationSessions: ReconciliationSessionItem[];
  productOverview: ProductOverviewData;
  onSelectTab: (tabId: string) => void;
}

function getReconciliationStatusLabel(status: ReconciliationSessionItem['status']): string {
  switch (status) {
    case 'RECONCILED':
      return 'Reconciled';
    case 'PARTIALLY_RECONCILED':
      return 'Partially Reconciled';
    case 'DISCREPANCY_DETECTED':
      return 'Discrepancy Detected';
    case 'UNDER_REVIEW':
      return 'Under Review';
    case 'NOT_RECONCILED':
    default:
      return 'Not Reconciled';
  }
}

export function AccountOverviewTab({
  account,
  ledger,
  integrityReport,
  reconciliationSessions,
  productOverview,
  onSelectTab,
}: AccountOverviewTabProps) {
  const latestSession = reconciliationSessions[0] ?? null;
  const latestReconciledSession =
    reconciliationSessions.find((s) => s.status === 'RECONCILED' && s.closingExternalBalance) ??
    reconciliationSessions.find((s) => s.closingExternalBalance !== null) ??
    null;
  const policy =
    integrityReport?.reconciliationPolicy ??
    account.configuration?.reconciliationPolicy ??
    account.reconciliationPolicy ??
    'EXTERNAL_RECONCILIATION_OPTIONAL';
  const policyLabel =
    policy === 'INTERNAL_ONLY'
      ? 'Internal Ledger Only'
      : policy === 'EXTERNAL_RECONCILIATION_REQUIRED'
        ? 'External Reconciliation Required'
        : 'External Reconciliation Optional';

  return (
    <div className="stack">
      <section className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Account Summary &amp; Ledger Position</h3>
            <p className="card-subtitle">
              {account.accountType.replace(/_/g, ' ')} · Status: <strong>{account.status}</strong>{' '}
              · Your Role: <strong>{account.currentUserRole.name}</strong> · Visibility:{' '}
              <strong>{account.contributionVisibility}</strong>
            </p>
            {(account.purpose || account.description) && (
              <p className="card-subtitle">
                {account.purpose ? `Purpose: ${account.purpose}` : ''}
                {account.purpose && account.description ? ' · ' : ''}
                {account.description ?? ''}
              </p>
            )}
          </div>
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

      <section className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Reconciliation Status</h3>
            <p className="card-subtitle">
              Policy: <strong>{policyLabel}</strong>. Recorded ledger balances reflect posted
              internal journal entries; externally reconciled balances reflect verified external
              statements (not independently verified external bank/M-Pesa custody).
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onSelectTab('reconciliation')}
          >
            Open Reconciliation
          </button>
        </div>

        <dl className="metrics-grid">
          <div className="metric">
            <dt>Recorded Ledger Balance (Internal)</dt>
            <dd>
              {account.currency} {ledger.recordedBalance}
            </dd>
          </div>
          <div className="metric">
            <dt>Externally Reconciled Balance</dt>
            <dd>
              {policy === 'INTERNAL_ONLY'
                ? 'Internal ledger only (not required)'
                : latestReconciledSession?.closingExternalBalance
                  ? `${account.currency} ${latestReconciledSession.closingExternalBalance}`
                  : 'Not yet reconciled'}
            </dd>
          </div>
          <div className="metric">
            <dt>Latest Session Status</dt>
            <dd
              className={
                latestSession?.status === 'RECONCILED'
                  ? 'text-ok'
                  : latestSession?.status === 'DISCREPANCY_DETECTED'
                    ? 'text-warn'
                    : ''
              }
            >
              {latestSession
                ? getReconciliationStatusLabel(latestSession.status)
                : 'No sessions yet'}
            </dd>
          </div>
          <div className="metric">
            <dt>Reconciliation Sessions</dt>
            <dd>{reconciliationSessions.length}</dd>
          </div>
        </dl>

        {latestSession && (
          <p className="card-subtitle" style={{ marginTop: '0.75rem' }}>
            Latest period: {new Date(latestSession.periodStart).toLocaleDateString()} –{' '}
            {new Date(latestSession.periodEnd).toLocaleDateString()}
            {latestSession.completedAt
              ? ` · Completed ${new Date(latestSession.completedAt).toLocaleString()}`
              : ' · In progress'}
          </p>
        )}
      </section>

      {integrityReport && (
        <section className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Financial Integrity Report</h3>
              <p className="card-subtitle">
                Cross-product verification between operational records and the double-entry ledger.
              </p>
            </div>
            <span className={`pill ${integrityReport.isHealthy ? '' : 'pill-warn'}`}>
              {integrityReport.isHealthy ? 'HEALTHY' : 'ATTENTION REQUIRED'}
            </span>
          </div>

          <dl className="metrics-grid">
            <div className="metric">
              <dt>Unposted Transactions</dt>
              <dd>{integrityReport.summary.unpostedCount}</dd>
            </div>
            <div className="metric">
              <dt>Awaiting Reconciliation</dt>
              <dd>{integrityReport.summary.unreconciledCount}</dd>
            </div>
            <div className="metric">
              <dt>Open Recon Discrepancies</dt>
              <dd className={integrityReport.summary.openReconDiscrepancies > 0 ? 'text-warn' : ''}>
                {integrityReport.summary.openReconDiscrepancies}
              </dd>
            </div>
            <div className="metric">
              <dt>Cross-Product Sync Errors</dt>
              <dd
                className={
                  integrityReport.summary.paidExpensesMissingTx +
                    integrityReport.summary.paidWelfareMissingTx +
                    integrityReport.summary.reversedContributionsNotSynced >
                  0
                    ? 'text-warn'
                    : 'text-ok'
                }
              >
                {integrityReport.summary.paidExpensesMissingTx +
                  integrityReport.summary.paidWelfareMissingTx +
                  integrityReport.summary.reversedContributionsNotSynced}
              </dd>
            </div>
          </dl>

          {integrityReport.issues.length > 0 && (
            <ul className="checklist" style={{ marginTop: '0.9rem' }}>
              {integrityReport.issues.map((issue, index) => (
                <li
                  key={`${issue.code}-${index}`}
                  className={
                    issue.severity === 'ERROR'
                      ? 'text-error'
                      : issue.severity === 'WARNING'
                        ? 'text-warn'
                        : ''
                  }
                >
                  <strong>[{issue.severity}]</strong> {issue.message}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {account.accountType === 'FUNDRAISING' && productOverview.fundraising && (
        <section className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Fundraising Summary</h3>
              <p className="card-subtitle">Campaign progress, pledges, and contributions.</p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onSelectTab('fundraising')}
            >
              Open Fundraising
            </button>
          </div>
          <dl className="metrics-grid">
            <div className="metric">
              <dt>Target Amount</dt>
              <dd>
                {Number(productOverview.fundraising.targetAmount) > 0
                  ? `${account.currency} ${productOverview.fundraising.targetAmount}`
                  : 'Target not set'}
              </dd>
            </div>
            <div className="metric">
              <dt>Total Received</dt>
              <dd>
                {account.currency} {productOverview.fundraising.totalReceived}
              </dd>
            </div>
            <div className="metric">
              <dt>Total Pledged</dt>
              <dd>
                {account.currency} {productOverview.fundraising.totalPledged}
              </dd>
            </div>
            <div className="metric">
              <dt>Completion</dt>
              <dd>
                {productOverview.fundraising.completionPercentage !== null
                  ? `${productOverview.fundraising.completionPercentage}%`
                  : 'Target not set'}
              </dd>
            </div>
          </dl>
        </section>
      )}

      {account.accountType === 'SHARE_SAVINGS' && productOverview.shares && (
        <section className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Shares Summary</h3>
              <p className="card-subtitle">Group share capital and your holdings.</p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onSelectTab('shares')}
            >
              Open Shares
            </button>
          </div>
          <dl className="metrics-grid">
            <div className="metric">
              <dt>Total Shares Issued</dt>
              <dd>{productOverview.shares.totalShares}</dd>
            </div>
            <div className="metric">
              <dt>Total Share Value</dt>
              <dd>
                {account.currency} {productOverview.shares.totalShareValue}
              </dd>
            </div>
            <div className="metric">
              <dt>My Shares</dt>
              <dd>{productOverview.shares.myShares}</dd>
            </div>
            <div className="metric">
              <dt>My Share Value</dt>
              <dd>
                {account.currency} {productOverview.shares.myShareValue}
              </dd>
            </div>
          </dl>
        </section>
      )}

      {account.accountType === 'SAVINGS_LENDING' && productOverview.savings && (
        <section className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Savings &amp; Loans Summary</h3>
              <p className="card-subtitle">Member savings balances and active loan portfolio.</p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onSelectTab('savings-loans')}
            >
              Open Savings &amp; Loans
            </button>
          </div>
          <dl className="metrics-grid">
            <div className="metric">
              <dt>Total Savings Balance</dt>
              <dd>
                {account.currency} {productOverview.savings.totalSavingsBalance}
              </dd>
            </div>
            <div className="metric">
              <dt>My Savings Balance</dt>
              <dd>
                {account.currency} {productOverview.savings.mySavingsBalance}
              </dd>
            </div>
            <div className="metric">
              <dt>Active Loans</dt>
              <dd>
                {(productOverview.loans ?? []).filter((l) => l.status === 'ACTIVE').length}
              </dd>
            </div>
            <div className="metric">
              <dt>Monthly Interest Rate</dt>
              <dd>
                {productOverview.loanConfig
                  ? `${productOverview.loanConfig.monthlyInterestRate}%`
                  : 'Not configured'}
              </dd>
            </div>
          </dl>
        </section>
      )}

      {account.accountType === 'WELFARE_EMERGENCY' && productOverview.welfare && (
        <section className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Welfare Summary</h3>
              <p className="card-subtitle">Welfare fund contributions and assistance disbursements.</p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onSelectTab('welfare')}
            >
              Open Welfare
            </button>
          </div>
          <dl className="metrics-grid">
            <div className="metric">
              <dt>Total Contributed</dt>
              <dd>
                {account.currency} {productOverview.welfare.totalContributed}
              </dd>
            </div>
            <div className="metric">
              <dt>My Contributions</dt>
              <dd>
                {account.currency} {productOverview.welfare.myContributed}
              </dd>
            </div>
            <div className="metric">
              <dt>Total Approved</dt>
              <dd>
                {account.currency} {productOverview.welfare.totalApproved}
              </dd>
            </div>
            <div className="metric">
              <dt>Total Disbursed</dt>
              <dd>
                {account.currency} {productOverview.welfare.totalDisbursed}
              </dd>
            </div>
          </dl>
        </section>
      )}
    </div>
  );
}
