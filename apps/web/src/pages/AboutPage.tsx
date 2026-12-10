import { Link } from 'react-router-dom';
import {
  CheckCircleIcon,
  LandmarkIcon,
  ShieldCheckIcon,
  UsersIcon,
  WalletIcon,
} from '../components/public/PublicIcons';
import { TARGET_GROUPS } from '../data/publicContent';
import { PublicLayout } from '../layouts/PublicLayout';

const ABOUT_PILLARS = [
  {
    icon: WalletIcon,
    title: 'What Pesa-plan is',
    description:
      'A financial management, reconciliation and accountability platform built for member-led groups that pool and manage money together.',
  },
  {
    icon: UsersIcon,
    title: 'Who it is intended for',
    description:
      'Savings groups, investment groups, chamas, welfare funds, cooperatives and community-based organisations across Kenya.',
  },
  {
    icon: ShieldCheckIcon,
    title: 'Non-custodial governance',
    description:
      'Groups retain full custody of funds in their existing M-Pesa, bank or cash arrangements while enforcing clear roles and approvals.',
  },
  {
    icon: LandmarkIcon,
    title: 'Double-entry integrity',
    description:
      'Posted transactions record balanced debits and credits, remain immutable, and use explicit reversals for corrections.',
  },
];

const ACCOUNTABILITY_CONTROLS = [
  {
    title: 'Double-entry ledger',
    description: 'Every posted financial transaction balances debits and credits.',
  },
  {
    title: 'Immutable posted records',
    description: 'Posted entries cannot be silently edited or deleted.',
  },
  {
    title: 'Corrections via reversals',
    description: 'Adjustments create linked reversal entries that preserve history.',
  },
  {
    title: 'Role-based & account-level access',
    description: 'Permissions are enforced on the server per group and per financial account.',
  },
  {
    title: 'Approval separation',
    description: 'Configurable rules restrict self-approval on expenses and welfare payouts.',
  },
  {
    title: 'Auditable activity logs',
    description: 'Administrative, membership and financial actions are recorded with actor and timestamp.',
  },
];

export function AboutPage() {
  return (
    <PublicLayout>
      <section className="pub-page-hero">
        <div className="pub-container">
          <span className="pub-hero-pill">About Pesa-plan</span>
          <h1 className="pub-page-title">
            Accountable financial record keeping for organised collectives
          </h1>
          <p className="pub-page-lead">
            Pesa-plan was created to help savings groups, investment groups, chamas, welfare
            groups and cooperatives maintain clear financial records without surrendering custody
            of their funds.
          </p>
        </div>
      </section>

      <section className="pub-section">
        <div className="pub-container">
          <div className="pub-about-pillars">
            {ABOUT_PILLARS.map((pillar) => (
              <article key={pillar.title} className="pub-pillar-card">
                <div className="pub-feature-icon-wrap">
                  <pillar.icon className="pub-feature-icon" />
                </div>
                <h2 className="pub-pillar-title">{pillar.title}</h2>
                <p className="pub-pillar-desc">{pillar.description}</p>
              </article>
            ))}
          </div>

          <div className="pub-about-statement">
            <div className="pub-about-story">
              <h2>The problem it addresses &amp; why it exists</h2>
              <p>
                Many collectives manage significant pooled resources using disconnected
                spreadsheets, paper notebooks and chat messages. Over time, members struggle to
                verify balances, track pledges or share obligations, audit loan repayments, or
                reconcile M-Pesa and bank statements.
              </p>
              <p>
                Pesa-plan replaces fragmented tracking with one structured workspace where
                contributions, investments, lending, expenses and external statement reconciliation
                connect to a verifiable ledger.
              </p>
            </div>

            <div className="pub-custody-callout">
              <div className="pub-custody-head">
                <ShieldCheckIcon className="pub-custody-icon" />
                <h3>Non-custodial by design</h3>
              </div>
              <p>
                Pesa-plan does not hold or transfer members&apos; funds. Money remains in the
                group&apos;s existing M-Pesa, bank or cash arrangements. Pesa-plan provides the
                records, workflows and accountability tools to manage those funds transparently.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="pub-section pub-section-alt">
        <div className="pub-container">
          <div className="pub-section-head">
            <span className="pub-eyebrow">Transparency &amp; Organisation</span>
            <h2 className="pub-section-title">How accountability is enforced</h2>
          </div>
          <div className="pub-governance-list">
            {ACCOUNTABILITY_CONTROLS.map((item) => (
              <div key={item.title} className="pub-governance-item">
                <CheckCircleIcon className="pub-governance-check" />
                <div>
                  <h3 className="pub-governance-title">{item.title}</h3>
                  <p className="pub-governance-desc">{item.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="pub-section">
        <div className="pub-container">
          <div className="pub-section-head">
            <span className="pub-eyebrow">Collectives We Support</span>
            <h2 className="pub-section-title">Who Pesa-plan serves</h2>
          </div>
          <div className="pub-audience-grid">
            {TARGET_GROUPS.map((group) => (
              <article key={group.name} className="pub-audience-item">
                <h3 className="pub-audience-title">{group.name}</h3>
                <p className="pub-audience-desc">{group.description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="pub-cta-band">
        <div className="pub-container pub-cta-inner">
          <div className="pub-cta-copy">
            <h2 className="pub-cta-title">Ready to structure your group&apos;s records?</h2>
            <p className="pub-cta-subtitle">
              Create your personal account and set up your group workspace.
            </p>
          </div>
          <div className="pub-cta-actions">
            <Link to="/register" className="pub-btn pub-btn-primary pub-btn-lg">
              Create an account
            </Link>
            <Link to="/login" className="pub-btn pub-btn-glass pub-btn-lg">
              Sign in
            </Link>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
