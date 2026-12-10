import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ProductPreview } from '../components/public/ProductPreview';
import { ArrowRightIcon, FeatureIcon, ShieldCheckIcon } from '../components/public/PublicIcons';
import { ALL_FAQ_ITEMS, FEATURE_CATEGORIES, TARGET_GROUPS } from '../data/publicContent';
import { PublicLayout } from '../layouts/PublicLayout';

const HOME_HOW_IT_WORKS_PREVIEW = [
  {
    step: '01',
    title: 'Create your group workspace',
    description: 'Register a personal account, create or join a group, and set up purpose-built financial accounts.',
  },
  {
    step: '02',
    title: 'Record and approve activity',
    description: 'Log contributions, share payments, savings, loans and expenses with role-based approval workflows.',
  },
  {
    step: '03',
    title: 'Reconcile and report',
    description: 'Import M-Pesa or bank statements, match ledger entries and inspect audit-ready financial reports.',
  },
];

export function LandingPage() {
  const homeFaqs = ALL_FAQ_ITEMS.slice(0, 2);
  const [openFaqId, setOpenFaqId] = useState<string | null>(homeFaqs[0].id);

  return (
    <PublicLayout>
      {/* 1 & 2. Hero + Product Preview */}
      <section className="pub-hero">
        <div className="pub-container pub-hero-grid">
          <div className="pub-hero-copy">
            <span className="pub-hero-pill">Non-Custodial Group Financial Platform</span>
            <h1 className="pub-hero-title">Bring clarity and accountability to group finances.</h1>
            <p className="pub-hero-subtitle">
              Pesa-plan helps savings groups, investment groups, chamas, cooperatives and organised
              collectives manage contributions, investments, loans, expenses and financial records
              in one transparent platform.
            </p>
            <div className="pub-hero-actions">
              <Link to="/register" className="pub-btn pub-btn-primary pub-btn-lg">
                <span>Get started</span>
                <ArrowRightIcon className="pub-btn-icon" />
              </Link>
              <Link to="/features" className="pub-btn pub-btn-glass pub-btn-lg">
                Explore features
              </Link>
            </div>
            <p className="pub-hero-note">
              <ShieldCheckIcon className="pub-hero-note-icon" />
              <span>
                Pesa-plan does not hold or transfer funds — money remains in your group&apos;s
                existing M-Pesa, bank or cash arrangements.
              </span>
            </p>
          </div>

          <div className="pub-hero-visual">
            <ProductPreview />
          </div>
        </div>
      </section>

      {/* 3. How it works (concise preview) */}
      <section className="pub-section">
        <div className="pub-container">
          <div className="pub-section-head pub-section-head-center">
            <span className="pub-eyebrow">How It Works</span>
            <h2 className="pub-section-title">Structured financial workflows from day one</h2>
            <p className="pub-section-lead">
              Keep money in your existing channels while centralising records, approvals and
              reconciliation.
            </p>
          </div>

          <ol className="pub-steps-grid pub-steps-grid-3">
            {HOME_HOW_IT_WORKS_PREVIEW.map((item) => (
              <li key={item.step} className="pub-step-card">
                <div className="pub-step-top">
                  <span className="pub-step-num" aria-hidden="true">
                    {item.step}
                  </span>
                  <span className="pub-step-line" aria-hidden="true" />
                </div>
                <h3 className="pub-step-title">{item.title}</h3>
                <p className="pub-step-desc">{item.description}</p>
              </li>
            ))}
          </ol>

          <div className="pub-section-cta">
            <Link to="/how-it-works" className="pub-text-link">
              <span>Read how Pesa-plan works</span>
              <ArrowRightIcon className="pub-btn-icon" />
            </Link>
          </div>
        </div>
      </section>

      {/* 4. Platform overview (concise capabilities) */}
      <section className="pub-section pub-section-alt">
        <div className="pub-container">
          <div className="pub-section-head">
            <span className="pub-eyebrow">Platform Overview</span>
            <h2 className="pub-section-title">Core capabilities built on a double-entry ledger</h2>
            <p className="pub-section-lead">
              Every module enforces server-side role permissions, immutable posted records and
              verifiable account balances.
            </p>
          </div>

          <div className="pub-capability-strip">
            {FEATURE_CATEGORIES.map((category) => (
              <article key={category.id} className="pub-capability-item">
                <div className="pub-feature-icon-wrap">
                  <FeatureIcon id={category.id} className="pub-feature-icon" />
                </div>
                <div className="pub-capability-body">
                  <h3 className="pub-feature-title">{category.title}</h3>
                  <p className="pub-feature-summary">{category.summary}</p>
                </div>
              </article>
            ))}
          </div>

          <div className="pub-section-cta pub-section-cta-left">
            <Link to="/features" className="pub-text-link">
              <span>Explore all features in detail</span>
              <ArrowRightIcon className="pub-btn-icon" />
            </Link>
          </div>
        </div>
      </section>

      {/* 5. Who it serves */}
      <section className="pub-section">
        <div className="pub-container">
          <div className="pub-section-head pub-section-head-center">
            <span className="pub-eyebrow">Who It Serves</span>
            <h2 className="pub-section-title">Designed for Kenyan collectives and member groups</h2>
            <p className="pub-section-lead">
              Configure separate accounts and permissions to match how your organisation operates.
            </p>
          </div>

          <div className="pub-audience-grid">
            {TARGET_GROUPS.map((group) => (
              <article key={group.name} className="pub-audience-item">
                <h3 className="pub-audience-title">{group.name}</h3>
                <p className="pub-audience-desc">{group.description}</p>
              </article>
            ))}
          </div>

          <div className="pub-section-cta">
            <Link to="/about" className="pub-text-link">
              <span>Learn more about Pesa-plan</span>
              <ArrowRightIcon className="pub-btn-icon" />
            </Link>
          </div>
        </div>
      </section>

      {/* 6. FAQ preview (two visible questions) */}
      <section className="pub-section pub-section-alt">
        <div className="pub-container pub-faq-container">
          <div className="pub-section-head pub-section-head-center">
            <span className="pub-eyebrow">Frequently Asked Questions</span>
            <h2 className="pub-section-title">Quick answers</h2>
          </div>

          <div className="pub-faq-list">
            {homeFaqs.map((item) => {
              const isOpen = openFaqId === item.id;
              return (
                <div key={item.id} className={`pub-faq-item${isOpen ? ' is-open' : ''}`}>
                  <button
                    type="button"
                    className="pub-faq-trigger"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqId(isOpen ? null : item.id)}
                  >
                    <span>{item.question}</span>
                    <span className="pub-faq-icon" aria-hidden="true">
                      {isOpen ? '−' : '+'}
                    </span>
                  </button>
                  {isOpen && <div className="pub-faq-answer">{item.answer}</div>}
                </div>
              );
            })}
          </div>

          <div className="pub-section-cta">
            <Link to="/faq" className="pub-text-link">
              <span>View all frequently asked questions</span>
              <ArrowRightIcon className="pub-btn-icon" />
            </Link>
          </div>
        </div>
      </section>

      {/* 7. Final CTA */}
      <section className="pub-cta-band">
        <div className="pub-container pub-cta-inner">
          <div className="pub-cta-copy">
            <h2 className="pub-cta-title">Your group&apos;s finances deserve clarity.</h2>
            <p className="pub-cta-subtitle">
              Create your personal account, set up your group workspace and keep every contribution,
              loan, expense and reconciliation record transparent.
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
