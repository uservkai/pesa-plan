import { useState, type FormEvent } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { PublicLayout } from '../layouts/PublicLayout';
import { authApi } from '../services/apiClient';

interface VerifyLocationState {
  email?: string;
  message?: string;
}

export function VerifyEmailPage() {
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const state = (location.state as VerifyLocationState | null) ?? null;

  const initialEmail = state?.email ?? searchParams.get('email') ?? '';

  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [infoMessage, setInfoMessage] = useState<string | null>(
    state?.message ??
      'Enter your email address and the 6-digit verification code sent to your inbox.',
  );
  const [error, setError] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);

  async function handleVerify(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setInfoMessage(null);

    const normalizedEmail = email.trim().toLowerCase();
    const trimmedCode = code.trim();

    if (!normalizedEmail) {
      setError('Email address is required.');
      return;
    }
    if (!/^\d{6}$/.test(trimmedCode)) {
      setError('Please enter the 6-digit numeric verification code.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await authApi.verifyEmail({ email: normalizedEmail, code: trimmedCode });
      setVerified(true);
      setInfoMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify email.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResend() {
    setError(null);
    setInfoMessage(null);

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setError('Enter your email address to request a new verification code.');
      return;
    }

    setResending(true);
    try {
      const res = await authApi.resendVerification({ email: normalizedEmail });
      setInfoMessage(res.message);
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
              <h1 className="auth-title">Verify your email address</h1>
              <p className="card-subtitle">
                Email ownership verification is required before signing in to Pesa-plan.
              </p>
            </div>
          </div>

          {infoMessage && (
            <div
              className={`status-banner ${verified ? 'status-success' : 'status-info'}`}
              role="status"
            >
              {infoMessage}
            </div>
          )}

          {error && (
            <div className="status-banner status-error" role="alert">
              {error}
            </div>
          )}

          {verified ? (
            <div className="form-stack">
              <Link to="/login" className="btn btn-full">
                Continue to Sign In
              </Link>
            </div>
          ) : (
            <form className="form-stack" onSubmit={handleVerify} noValidate>
              <div className="field">
                <label htmlFor="verify-email">Email address</label>
                <input
                  id="verify-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="amina@example.com"
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="verify-code">6-digit verification code</label>
                <input
                  id="verify-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456"
                  required
                />
              </div>

              <button type="submit" className="btn btn-full" disabled={submitting}>
                {submitting ? 'Verifying…' : 'Verify Email'}
              </button>

              <button
                type="button"
                className="btn btn-secondary btn-full"
                onClick={() => void handleResend()}
                disabled={resending}
              >
                {resending ? 'Sending new code…' : 'Resend verification code'}
              </button>
            </form>
          )}

          <p className="auth-footer">
            Already verified? <Link to="/login">Sign in</Link>
          </p>
        </div>
      </div>
    </PublicLayout>
  );
}
