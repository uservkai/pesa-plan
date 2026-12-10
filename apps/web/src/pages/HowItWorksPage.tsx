import { Link } from 'react-router-dom';
import { ProductPreview } from '../components/public/ProductPreview';
import { ArrowRightIcon, ShieldCheckIcon } from '../components/public/PublicIcons';
import { HOW_IT_WORKS_STEPS } from '../data/publicContent';
import { PublicLayout } from '../layouts/PublicLayout';

const ROLE_SUMMARIES = [
  {
    role: 'Group Administrator',
    responsibilities:
      'Creates the group workspace, configures currency and profile details, invites members, and manages group-level and account-level roles.',
  },
  {
    role: 'Treasurer & Account Managers',
    responsibilities:
      'Sets up financial accounts, records contributions, share payments, savings and expenses, imports external statements, and runs reconciliation sessions.',
  },
  {
    role: 'Committee Approvers',
    responsibilities:
      'Reviews and approves or rejects loan applications, operational expenses and welfare assistance requests according to group policy.',
  },
  {
    role: 'Group Members',
    responsibilities:
      'Submits loan or welfare requests, views permitted account balances and transaction histories, and tracks personal pledges, shares and repayments.',
  },
];

const WORKFLOW_CONNECTIONS = [
  {
    area: 'Contributions & Fundraising',
    detail: 'Campaign targets, member pledges and actual payments are recorded with payment references and reflected in the Fundraising account ledger.',
  },
  {
    area: 'Savings & Lending',
    detail: 'Savings deposits build member balances while loan requests check eligibility, draw from configured funding sources and track repayments.',
  },
  {
    area: 'Investment Pools',
    detail: 'Share purchases, recurring contribution obligations, penalties and period return distributions are calculated against member shareholdings.',
  },
  {
    area: 'Expenses & Welfare',
    detail: 'Operational expenses and emergency welfare requests follow configurable approval rules before disbursement is recorded.',
  },
  {
    area: 'External Statement Reconciliation',
    detail: 'M-Pesa, bank and cash statements are imported and matched against posted ledger transactions to investigate discrepancies.',
  },
];

export function HowItWorksPage() {
  return (
    <PublicLayout>
      <section className="pub-page-hero">
        <div className="pub-container">
          <span className="pub-hero-pill">How It Works</span>
          <h1 className="pub-page-title">
            From group setup to reconciled financial records
          </h1>
          <p className="pub-page-lead">
            Follow how administrators, treasurers and members use Pesa-plan alongside the
            group&apos;s existing M-Pesa, bank and cash channels.
          </p>
        </div>
      </section>

      {/* Non-custodial distinction */}
      <section className="pub-section">
        <div className="pub-container pub-how-intro-grid">
          <div className="pub-custody-callout pub-custody-callout-flush">
            <div className="pub-custody-head">
              <ShieldCheckIcon className="pub-custody-icon" />
              <h2>Record-keeping software, not a funds custodian</h2>
            </div>
            <p>
              Pesa-plan is a financial management and record-keeping platform. It does not itself
              hold, receive or transfer members&apos; funds, and it does not initiate live M-Pesa
              or bank payouts.
            </p>
            <p>
              Money remains in your group&apos;s existing M-Pesa, bank or cash arrangements.
              Pesa-plan records financial events, enforces approval workflows, imports external
              statements and reconciles your books against what actually occurred.
            </p>
          </div>

          <div>
            <ProductPreview />
          </div>
        </div>
      </section>

      {/* 6-Step Journey */}
      <section className="pub-section pub-section-alt">
        <div className="pub-container">
          <div className="pub-section-head">
            <span className="pub-eyebrow">Step-by-Step Journey</span>
            <h2 className="pub-section-title">Six steps from onboarding to reconciliation</h2>
          </div>

          <ol className="pub-steps-grid pub-steps-grid-3">
            {HOW_IT_WORKS_STEPS.map((item) => (
              <li key={item.step} className="pub-step-card">
                <div className="pub-step-top">
                  <span className="pub-step-num" aria-hidden="true">
                    {item.step}
                  </span>
                  <span className="pub-step-role">{item.rolesInvolved}</span>
                </div>
                <h3 className="pub-step-title">{item.title}</h3>
                <p className="pub-step-desc">{item.description}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Roles & Workflows */}
      <section className="pub-section">
        <div className="pub-container pub-how-details-grid">
          <div>
            <div className="pub-section-head">
              <span className="pub-eyebrow">Roles &amp; Responsibilities</span>
              <h2 className="pub-section-title">How group roles work together</h2>
            </div>
            <div className="pub-role-list">
              {ROLE_SUMMARIES.map((item) => (
                <article key={item.role} className="pub-role-item">
                  <h3>{item.role}</h3>
                  <p>{item.responsibilities}</p>
                </article>
              ))}
            </div>
          </div>

          <div>
            <div className="pub-section-head">
              <span className="pub-eyebrow">Connected Ledger</span>
              <h2 className="pub-section-title">How workflows fit together</h2>
            </div>
            <div className="pub-role-list">
              {WORKFLOW_CONNECTIONS.map((item) => (
                <article key={item.area} className="pub-role-item">
                  <h3>{item.area}</h3>
                  <p>{item.detail}</p>
                </article>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="pub-cta-band">
        <div className="pub-container pub-cta-inner">
          <div className="pub-cta-copy">
            <h2 className="pub-cta-title">Ready to set up your group workspace?</h2>
            <p className="pub-cta-subtitle">
              Create your personal account or explore the detailed platform capabilities.
            </p>
          </div>
          <div className="pub-cta-actions">
            <Link to="/register" className="pub-btn pub-btn-primary pub-btn-lg">
              <span>Create an account</span>
              <ArrowRightIcon className="pub-btn-icon" />
            </Link>
            <Link to="/features" className="pub-btn pub-btn-glass pub-btn-lg">
              Explore features
            </Link>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
