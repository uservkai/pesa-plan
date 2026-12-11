import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PasswordInput } from '../components/PasswordInput';
import { useAuth } from '../context/AuthContext';
import { PublicLayout } from '../layouts/PublicLayout';
import { ApiError, authApi } from '../services/apiClient';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [verificationRequiredEmail, setVerificationRequiredEmail] = useState<string | null>(null);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setVerificationRequiredEmail(null);
    setResendMessage(null);

    if (!email.trim() || !password) {
      setError('Please enter both your email address and password.');
      return;
    }

    setSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EMAIL_NOT_VERIFIED') {
        setVerificationRequiredEmail(err.email ?? email.trim().toLowerCase());
      }
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResendVerification() {
    if (!verificationRequiredEmail) return;
    setResending(true);
    setResendMessage(null);
    try {
      const res = await authApi.resendVerification({ email: verificationRequiredEmail });
      setResendMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resend verification code.');
    } finally {
      setResending(false);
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
              <h1 className="auth-title">Sign in to Pesa-plan</h1>
              <p className="card-subtitle">
                One personal login for all your groups and financial accounts.
              </p>
            </div>
          </div>

          {error && (
            <div className="status-banner status-error" role="alert">
              <div>{error}</div>
              {verificationRequiredEmail && (
                <div style={{ marginTop: '0.5rem', display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <Link
                    to={`/verify-email?email=${encodeURIComponent(verificationRequiredEmail)}`}
                    className="btn btn-secondary btn-sm"
                  >
                    Enter verification code
                  </Link>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void handleResendVerification()}
                    disabled={resending}
                  >
                    {resending ? 'Sending…' : 'Resend verification code'}
                  </button>
                </div>
              )}
            </div>
          )}

          {resendMessage && (
            <div className="status-banner status-info" role="status">
              {resendMessage}
            </div>
          )}

          <form className="form-stack" onSubmit={handleSubmit} noValidate>
            <div className="field">
              <label htmlFor="login-email">Email address</label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="amina@example.com"
                required
              />
            </div>

            <div className="field">
              <label htmlFor="login-password">Password</label>
              <PasswordInput
                id="login-password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                required
              />
            </div>

            <button type="submit" className="btn btn-full" disabled={submitting}>
              {submitting ? 'Signing in…' : 'Sign In'}
            </button>
          </form>

          <p className="auth-footer" style={{ marginBottom: '0.5rem' }}>
            <Link to="/forgot-password">Forgot password?</Link>
          </p>

          <p className="auth-footer">
            Don&apos;t have an account yet? <Link to="/register">Create a personal account</Link>
          </p>
        </div>
      </div>
    </PublicLayout>
  );
}
