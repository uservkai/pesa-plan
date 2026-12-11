import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PasswordInput } from '../components/PasswordInput';
import { useAuth } from '../context/AuthContext';
import { PublicLayout } from '../layouts/PublicLayout';

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    if (fullName.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    if (!email.trim()) {
      setError('Email address is required.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!acceptedTerms) {
      setError('Please accept the Terms of Service and Privacy Policy to continue.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await register({
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim() || undefined,
        password,
      });
      navigate('/verify-email', {
        replace: true,
        state: { email: result.email, message: result.message },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register account.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <PublicLayout>
      <div className="auth-layout">
        <div className="auth-card card">
          <div className="auth-header">
            <div className="brand-mark" aria-hidden="true">
              PP
            </div>
            <div>
              <h1 className="auth-title">Create your Pesa-plan account</h1>
              <p className="card-subtitle">
                Your personal identity lets you participate in multiple groups with distinct roles.
              </p>
            </div>
          </div>

          {error && (
            <div className="status-banner status-error" role="alert">
              {error}
            </div>
          )}

          <form className="form-stack" onSubmit={handleSubmit} noValidate>
            <div className="field">
              <label htmlFor="reg-fullname">Full name</label>
              <input
                id="reg-fullname"
                type="text"
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Amina Wanjiku"
                required
              />
            </div>

            <div className="field">
              <label htmlFor="reg-email">Email address</label>
              <input
                id="reg-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="amina@example.com"
                required
              />
            </div>

            <div className="field">
              <label htmlFor="reg-phone">Phone number (optional)</label>
              <input
                id="reg-phone"
                type="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+254712345678"
              />
            </div>

            <div className="field">
              <label htmlFor="reg-password">Password (min 8 characters)</label>
              <PasswordInput
                id="reg-password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Choose a strong password"
                required
              />
            </div>

            <div className="field">
              <label htmlFor="reg-confirm-password">Confirm password</label>
              <PasswordInput
                id="reg-confirm-password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat your password"
                required
              />
            </div>

            <div className="auth-terms-field">
              <label htmlFor="reg-accept-terms" className="auth-terms-label">
                <input
                  id="reg-accept-terms"
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => setAcceptedTerms(e.target.checked)}
                />
                <span>
                  I agree to the <Link to="/terms">Terms of Service</Link> and have read the{' '}
                  <Link to="/privacy-policy">Privacy Policy</Link>.
                </span>
              </label>
            </div>

            <button type="submit" className="btn btn-full" disabled={submitting}>
              {submitting ? 'Creating account…' : 'Create Account'}
            </button>
          </form>

          <p className="auth-footer">
            Already registered? <Link to="/login">Sign in</Link>
          </p>
        </div>
      </div>
    </PublicLayout>
  );
}
