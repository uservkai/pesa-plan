import { Link } from 'react-router-dom';
import { FeatureIcon } from '../components/public/PublicIcons';
import { FEATURE_CATEGORIES } from '../data/publicContent';
import { PublicLayout } from '../layouts/PublicLayout';

export function FeaturesPage() {
  return (
    <PublicLayout>
      <section className="pub-page-hero">
        <div className="pub-container">
          <span className="pub-hero-pill">Platform Capabilities</span>
          <h1 className="pub-page-title">
            Implemented financial workflows for organised collectives
          </h1>
          <p className="pub-page-lead">
            Every capability listed below is implemented in Pesa-plan and backed by server-enforced
            permissions and double-entry ledger accounting.
          </p>
        </div>
      </section>

      <section className="pub-section">
        <div className="pub-container">
          <div className="pub-feature-detail-grid">
            {FEATURE_CATEGORIES.map((category) => (
              <article key={category.id} id={category.id} className="pub-feature-detail-card">
                <div className="pub-feature-detail-top">
                  <div className="pub-feature-icon-wrap">
                    <FeatureIcon id={category.id} className="pub-feature-icon" />
                  </div>
                  <div className="pub-feature-detail-headings">
                    <h2 className="pub-feature-detail-title">{category.title}</h2>
                    {category.accountType && (
                      <span className="pub-tag">{category.accountType}</span>
                    )}
                  </div>
                </div>
                <p className="pub-feature-detail-summary">{category.summary}</p>
                <p className="pub-feature-why">
                  <strong>Why it matters:</strong> {category.whyItMatters}
                </p>
                <ul className="pub-check-list">
                  {category.capabilities.map((cap) => (
                    <li key={cap}>{cap}</li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="pub-cta-band">
        <div className="pub-container pub-cta-inner">
          <div className="pub-cta-copy">
            <h2 className="pub-cta-title">Your group&apos;s finances deserve clarity.</h2>
            <p className="pub-cta-subtitle">
              Create an account to set up your group and financial accounts, or sign in to continue.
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
