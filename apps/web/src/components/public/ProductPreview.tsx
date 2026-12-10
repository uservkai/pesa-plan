import { ShieldCheckIcon } from './PublicIcons';

export function ProductPreview() {
  const sampleAccounts = [
    {
      name: 'Contributions & Fundraising',
      type: 'FUNDRAISING',
      workflow: 'Campaigns, pledges & fulfilment',
    },
    {
      name: 'Share Investment Pool',
      type: 'SHARES INVESTMENT',
      workflow: 'Share ownership & return allocation',
    },
    {
      name: 'Savings & Member Lending',
      type: 'SAVINGS LENDING',
      workflow: 'Loan requests, approvals & repayments',
    },
    {
      name: 'Operations & Welfare Reserve',
      type: 'EXPENSES / WELFARE',
      workflow: 'Approval rules & disbursements',
    },
  ];

  return (
    <div className="preview-frame" aria-label="Illustrative preview of the Pesa-plan workspace">
      <div className="preview-banner">
        <span className="preview-badge">Illustrative Preview</span>
        <span className="preview-caption">Sample workspace layout — no live figures</span>
      </div>

      <div className="preview-shell">
        <div className="preview-topbar">
          <div className="preview-group-info">
            <span className="preview-group-label">Active Group Workspace</span>
            <strong className="preview-group-name">Sample Savings &amp; Investment Group</strong>
          </div>
          <span className="preview-role-pill">Treasurer · KES</span>
        </div>

        <div className="preview-metrics">
          <div className="preview-metric">
            <span className="preview-metric-label">Accounting</span>
            <strong className="preview-metric-value">Double-Entry</strong>
          </div>
          <div className="preview-metric">
            <span className="preview-metric-label">Ledger Check</span>
            <strong className="preview-metric-value preview-ok">Debits = Credits</strong>
          </div>
          <div className="preview-metric">
            <span className="preview-metric-label">Custody</span>
            <strong className="preview-metric-value">Non-Custodial</strong>
          </div>
        </div>

        <div className="preview-accounts-list">
          {sampleAccounts.map((acct) => (
            <div key={acct.name} className="preview-account-row">
              <div className="preview-account-text">
                <div className="preview-account-name">{acct.name}</div>
                <div className="preview-account-meta">
                  {acct.type} · {acct.workflow}
                </div>
              </div>
              <span className="preview-status-pill">ACTIVE</span>
            </div>
          ))}
        </div>

        <div className="preview-footer-bar">
          <span className="preview-footer-item">
            <ShieldCheckIcon className="preview-footer-icon" />
            Immutable audit trail
          </span>
          <span>M-Pesa / Bank / Cash reconciliation</span>
        </div>
      </div>
    </div>
  );
}
