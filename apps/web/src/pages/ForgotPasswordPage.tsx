import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { PasswordInput } from '../components/PasswordInput';
import { PublicLayout } from '../layouts/PublicLayout';
import { authApi } from '../services/apiClient';

export function ForgotPasswordPage() {
  const [step, setStep] = useState<'request' | 'reset' | 'done'>('request');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleRequestReset(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setInfoMessage(null);

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setError('Please enter your registered email address.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await authApi.forgotPassword({ email: normalizedEmail });
      setEmail(normalizedEmail);
      setInfoMessage(res.message);
      setStep('reset');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send password reset code.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResendCode() {
    setError(null);
    setInfoMessage(null);
    setSubmitting(true);
    try {
      const res = await authApi.forgotPassword({ email: email.trim().toLowerCase() });
      setInfoMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resend password reset code.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResetPassword(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setInfoMessage(null);

    const trimmedCode = code.trim();
    if (!/^\d{6}$/.test(trimmedCode)) {
      setError('Please enter the 6-digit reset code sent to your email.');
      return;
    }
    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await authApi.resetPassword({
        email: email.trim().toLowerCase(),
        code: trimmedCode,
        newPassword,
      });
      setInfoMessage(res.message);
      setStep('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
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
              <h1 className="auth-title">Reset your password</h1>
              <p className="card-subtitle">
                Recover access to your Pesa-plan account using a one-time email code.
              </p>
            </div>
          </div>

          {infoMessage && (
            <div
              className={`status-banner ${step === 'done' ? 'status-success' : 'status-info'}`}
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

          {step === 'request' && (
            <form className="form-stack" onSubmit={handleRequestReset} noValidate>
              <div className="field">
                <label htmlFor="forgot-email">Registered email address</label>
                <input
                  id="forgot-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="amina@example.com"
                  required
                />
              </div>

              <button type="submit" className="btn btn-full" disabled={submitting}>
                {submitting ? 'Sending reset code…' : 'Send Reset Code'}
              </button>
            </form>
          )}

          {step === 'reset' && (
            <form className="form-stack" onSubmit={handleResetPassword} noValidate>
              <div className="field">
                <label htmlFor="reset-code">6-digit reset code</label>
                <input
                  id="reset-code"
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

              <div className="field">
                <label htmlFor="reset-password">New password (min 8 characters)</label>
                <PasswordInput
                  id="reset-password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Enter new password"
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="reset-confirm-password">Confirm new password</label>
                <PasswordInput
                  id="reset-confirm-password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm new password"
                  required
                />
              </div>

              <button type="submit" className="btn btn-full" disabled={submitting}>
                {submitting ? 'Resetting password…' : 'Reset Password'}
              </button>

              <button
                type="button"
                className="btn btn-secondary btn-full"
                onClick={() => void handleResendCode()}
                disabled={submitting}
              >
                Resend reset code
              </button>
            </form>
          )}

          {step === 'done' && (
            <div className="form-stack">
              <Link to="/login" className="btn btn-full">
                Continue to Sign In
              </Link>
            </div>
          )}

          <p className="auth-footer">
            Remembered your password? <Link to="/login">Sign in</Link>
          </p>
        </div>
      </div>
    </PublicLayout>
  );
}
