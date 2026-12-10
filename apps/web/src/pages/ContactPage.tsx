import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { PublicLayout } from '../layouts/PublicLayout';
import { ApiError, contactApi } from '../services/apiClient';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ContactPage() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;

    setError(null);
    setSuccessMessage(null);

    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim();
    const trimmedSubject = subject.trim();
    const trimmedMessage = message.trim();

    if (trimmedName.length < 2 || trimmedName.length > 120) {
      setError('Please enter your full name (between 2 and 120 characters).');
      return;
    }
    if (!trimmedEmail || trimmedEmail.length > 254 || !EMAIL_PATTERN.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (trimmedSubject.length < 2 || trimmedSubject.length > 200) {
      setError('Please enter a subject (between 2 and 200 characters).');
      return;
    }
    if (trimmedMessage.length < 10 || trimmedMessage.length > 5000) {
      setError('Please enter a message (between 10 and 5000 characters).');
      return;
    }

    setSubmitting(true);
    try {
      const result = await contactApi.submit({
        fullName: trimmedName,
        email: trimmedEmail,
        subject: trimmedSubject,
        message: trimmedMessage,
      });

      setSuccessMessage(
        result.message ||
          'Thank you for contacting Pesa-plan. Your message has been received successfully. Our team will review your enquiry and get back to you if a response is required.',
      );
      setFullName('');
      setEmail('');
      setSubject('');
      setMessage('');
    } catch (err) {
      if (err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 429) {
        setError(err.message);
      } else {
        setError('We could not submit your message at this time. Please try again shortly.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <PublicLayout>
      <section className="pub-page-hero">
        <div className="pub-container">
          <span className="pub-hero-pill">Contact</span>
          <h1 className="pub-page-title">Get in touch with the Pesa-plan team</h1>
          <p className="pub-page-lead">
            Have questions about group onboarding, account structure or platform governance? Send
            us an enquiry using the form below.
          </p>
        </div>
      </section>

      <section className="pub-section">
        <div className="pub-container pub-contact-grid">
          <div className="pub-contact-info">
            <h2 className="pub-contact-heading">Contact information</h2>
            <p className="pub-contact-note">
              Official operator contact details will be published here once confirmed prior to
              public launch.
            </p>

            <dl className="pub-contact-cards">
              <div className="pub-contact-card">
                <dt>Email address</dt>
                <dd>[Official support email — to be confirmed]</dd>
              </div>
              <div className="pub-contact-card">
                <dt>Phone number</dt>
                <dd>[Official contact phone — to be confirmed]</dd>
              </div>
              <div className="pub-contact-card">
                <dt>Location</dt>
                <dd>[Physical / postal address — to be confirmed]</dd>
              </div>
              <div className="pub-contact-card">
                <dt>In-app group support</dt>
                <dd>
                  Registered users can create groups, invite members and manage roles directly inside
                  the Pesa-plan workspace.
                </dd>
              </div>
            </dl>
          </div>

          <div className="pub-contact-form-wrap">
            {error && (
              <div className="status-banner status-error" role="alert">
                {error}
              </div>
            )}

            {successMessage && (
              <div className="status-banner status-success" role="status">
                {successMessage}
              </div>
            )}

            <form className="form-stack" onSubmit={handleSubmit} noValidate>
              <div className="field">
                <label htmlFor="contact-name">Full name</label>
                <input
                  id="contact-name"
                  type="text"
                  maxLength={120}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your full name"
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="contact-email">Email address</label>
                <input
                  id="contact-email"
                  type="email"
                  maxLength={254}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="contact-subject">Subject</label>
                <input
                  id="contact-subject"
                  type="text"
                  maxLength={200}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. Group onboarding enquiry"
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="contact-message">Message</label>
                <textarea
                  id="contact-message"
                  rows={5}
                  maxLength={5000}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Describe how we can help your group..."
                  required
                />
              </div>

              <p className="pub-contact-privacy">
                Information submitted through this form will be used solely to review and respond to
                your enquiry. Learn more in our{' '}
                <Link to="/privacy-policy">Privacy Policy</Link>.
              </p>

              <button type="submit" className="pub-btn pub-btn-primary pub-btn-lg" disabled={submitting}>
                {submitting ? 'Sending enquiry…' : 'Send enquiry'}
              </button>
            </form>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
}
