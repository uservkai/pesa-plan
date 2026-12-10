import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FAQ_CATEGORIES } from '../data/publicContent';
import { PublicLayout } from '../layouts/PublicLayout';

export function FaqPage() {
  const [openId, setOpenId] = useState<string | null>(FAQ_CATEGORIES[0].items[0].id);

  return (
    <PublicLayout>
      <section className="pub-page-hero">
        <div className="pub-container">
          <span className="pub-hero-pill">Frequently Asked Questions</span>
          <h1 className="pub-page-title">How Pesa-plan works in practice</h1>
          <p className="pub-page-lead">
            Clear answers about what Pesa-plan does, how group funds are handled, contributions,
            lending, permissions and getting started.
          </p>
        </div>
      </section>

      <section className="pub-section">
        <div className="pub-container pub-faq-container">
          <div className="pub-faq-categories">
            {FAQ_CATEGORIES.map((group) => (
              <div key={group.category} className="pub-faq-group">
                <h2 className="pub-faq-category-title">{group.category}</h2>
                <div className="pub-faq-list">
                  {group.items.map((item) => {
                    const isOpen = openId === item.id;
                    return (
                      <div key={item.id} className={`pub-faq-item${isOpen ? ' is-open' : ''}`}>
                        <button
                          type="button"
                          className="pub-faq-trigger"
                          aria-expanded={isOpen}
                          onClick={() => setOpenId(isOpen ? null : item.id)}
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
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="pub-cta-band">
        <div className="pub-container pub-cta-inner">
          <div className="pub-cta-copy">
            <h2 className="pub-cta-title">Your group&apos;s finances deserve clarity.</h2>
            <p className="pub-cta-subtitle">
              Create your personal account or sign in to access your group workspace.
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
