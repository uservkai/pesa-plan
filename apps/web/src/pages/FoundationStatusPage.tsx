import { useEffect, useState } from 'react';
import { fetchApiHealth, type HealthResponse } from '../services/apiClient';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'loaded'; data: HealthResponse }
  | { kind: 'error'; message: string };

export function FoundationStatusPage() {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });

  const loadHealth = (signal?: AbortSignal) => {
    setState({ kind: 'loading' });
    fetchApiHealth(signal)
      .then((data) => setState({ kind: 'loaded', data }))
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        const message =
          error instanceof Error ? error.message : 'Unable to reach Pesa-plan API';
        setState({ kind: 'error', message });
      });
  };

  useEffect(() => {
    const controller = new AbortController();
    loadHealth(controller.signal);
    return () => controller.abort();
  }, []);

  return (
    <div className="stack">
      <section className="card" aria-labelledby="api-health-heading">
        <div className="card-header">
          <div>
            <h2 id="api-health-heading" className="card-title">
              Backend &amp; PostgreSQL Readiness
            </h2>
            <p className="card-subtitle">
              Live check against <code>GET /api/v1/health</code> (no mock balances or placeholder
              records).
            </p>
          </div>
          <button type="button" className="btn" onClick={() => loadHealth()}>
            Refresh Status
          </button>
        </div>

        {state.kind === 'loading' && (
          <p className="status-banner status-loading" role="status">
            Checking API and PostgreSQL connectivity...
          </p>
        )}

        {state.kind === 'error' && (
          <div className="status-banner status-error" role="alert">
            <strong>API unreachable:</strong> {state.message}. Start the NestJS server in{' '}
            <code>apps/api</code> to inspect live readiness.
          </div>
        )}

        {state.kind === 'loaded' && (
          <dl className="metrics-grid">
            <div className="metric">
              <dt>API Status</dt>
              <dd className={state.data.status === 'ok' ? 'text-ok' : 'text-warn'}>
                {state.data.status.toUpperCase()}
              </dd>
            </div>
            <div className="metric">
              <dt>PostgreSQL</dt>
              <dd className={state.data.database === 'connected' ? 'text-ok' : 'text-warn'}>
                {state.data.database.toUpperCase()}
              </dd>
            </div>
            <div className="metric">
              <dt>Default Currency</dt>
              <dd>{state.data.defaultCurrency}</dd>
            </div>
            <div className="metric">
              <dt>Timezone</dt>
              <dd>{state.data.timezone}</dd>
            </div>
          </dl>
        )}
      </section>

      <section className="card" aria-labelledby="architecture-heading">
        <h2 id="architecture-heading" className="card-title">
          Confirmed MVP Foundation (Phase 1)
        </h2>
        <ul className="checklist">
          <li>
            <strong>Modular Monolith:</strong> NestJS REST API (<code>/api/v1</code>) with
            Swagger/OpenAPI documentation (<code>/api/docs</code>).
          </li>
          <li>
            <strong>Database &amp; Ledger Integrity:</strong> PostgreSQL + Prisma schema with UUID
            keys, <code>DECIMAL(19,4)</code> monetary precision, and balanced double-entry journal
            structures.
          </li>
          <li>
            <strong>MVP Account Types:</strong> Fundraising/Harambee, Share-Based Savings, Savings
            &amp; Lending, plus shared-foundation Welfare/Emergency and Custom accounts.
          </li>
          <li>
            <strong>Upcoming Phases:</strong> Authentication &amp; Identity (Phase 2), Groups &amp;
            Memberships (Phase 3), and Account Permissions (Phase 4).
          </li>
        </ul>
      </section>
    </div>
  );
}
