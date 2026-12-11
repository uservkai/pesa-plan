import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PasswordInput } from '../components/PasswordInput';
import { useAuth } from '../context/AuthContext';
import { PublicLayout } from '../layouts/PublicLayout';
import { usersApi } from '../services/apiClient';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [cancellingDeletion, setCancellingDeletion] = useState(false);

  const isPendingDeletionError = Boolean(
    error && error.toLowerCase().includes('scheduled for deletion'),
  );

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (!email.trim() || !password) {
      setError('Please enter both your email address and password.');
      return;
    }

    setSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelDeletion() {
    setError(null);
    setNotice(null);
    setCancellingDeletion(true);
    try {
      const res = await usersApi.cancelDeletion({
        email: email.trim(),
        password,
      });
      setNotice(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel deletion request.');
    } finally {
      setCancellingDeletion(false);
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

          {notice && (
            <div className="status-banner status-success" role="status">
              {notice}
            </div>
          )}

          {error && (
            <div className="status-banner status-error" role="alert">
              <p style={{ margin: 0 }}>{error}</p>
              {isPendingDeletionError && (
                <div style={{ marginTop: '0.6rem' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={cancellingDeletion}
                    onClick={() => void handleCancelDeletion()}
                  >
                    {cancellingDeletion ? 'Cancelling…' : 'Cancel Pending Deletion Request'}
                  </button>
                </div>
              )}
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

          <p className="auth-footer">
            Don&apos;t have an account yet? <Link to="/register">Create a personal account</Link>
          </p>
        </div>
      </div>
    </PublicLayout>
  );
}
