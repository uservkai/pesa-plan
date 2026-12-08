import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { accountsApi, ledgerApi } from '../services/apiClient';
import type { FinancialAccountSummary, FinancialIntegrityReport } from '../types/api';

interface AccountReportRow {
  account: FinancialAccountSummary;
  integrity: FinancialIntegrityReport | null;
}

export function ReportsPage({ mode = 'reports' }: { mode?: 'reports' | 'reconciliation' }) {
  const { activeGroup } = useAuth();
  const [rows, setRows] = useState<AccountReportRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeGroup) {
      setRows([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    accountsApi
      .listByGroup(activeGroup.id)
      .then(async (accounts) => {
        const enriched = await Promise.all(
          accounts.map(async (account) => {
            const integrity = await ledgerApi.getIntegrityReport(account.id).catch(() => null);
            return { account, integrity };
          }),
        );
        if (!cancelled) {
          setRows(enriched);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load account reports.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeGroup]);

  if (!activeGroup) {
    return (
      <section className="card">
        <h2 className="card-title">
          {mode === 'reconciliation' ? 'External Reconciliation' : 'Financial Reports & Integrity'}
        </h2>
        <p className="body-copy">Select or create a group to view account reports.</p>
        <div style={{ marginTop: '1rem' }}>
          <Link to="/groups" className="btn">
            Go to My Groups
          </Link>
        </div>
      </section>
    );
  }

  return (
    <div className="stack">
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              {mode === 'reconciliation'
                ? `Reconciliation Overview — ${activeGroup.name}`
                : `Financial Integrity & Reports — ${activeGroup.name}`}
            </h2>
            <p className="card-subtitle">
              {mode === 'reconciliation'
                ? 'Select an account to upload CSV/XLSX statements, match transactions, or review reconciliation policy.'
                : 'Ledger-derived balances, reconciliation policies, and cross-product integrity checks per financial account.'}
            </p>
          </div>
          <Link to="/accounts" className="btn btn-secondary btn-sm">
            All Accounts
          </Link>
        </div>

        {error && (
          <div className="status-banner status-error" role="alert">
            {error}
          </div>
        )}

        {loading ? (
          <p className="status-banner status-loading">Loading account reports…</p>
        ) : rows.length === 0 ? (
          <p className="card-subtitle">No accessible financial accounts in {activeGroup.name}.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Recorded Balance</th>
                  <th>Reconciliation Policy</th>
                  <th>Integrity</th>
                  <th>Open</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ account, integrity }) => (
                  <tr key={account.id}>
                    <td>
                      <strong>{account.name}</strong>
                    </td>
                    <td>{account.accountType.replace(/_/g, ' ')}</td>
                    <td>
                      <span className="pill">{account.status}</span>
                    </td>
                    <td>
                      {account.currency} {account.recordedBalance}
                    </td>
                    <td>
                      {(
                        integrity?.reconciliationPolicy ??
                        account.reconciliationPolicy ??
                        'EXTERNAL_RECONCILIATION_OPTIONAL'
                      ).replace(/_/g, ' ')}
                    </td>
                    <td>
                      {integrity ? (
                        <span className={`pill ${integrity.isHealthy ? '' : 'pill-warn'}`}>
                          {integrity.isHealthy ? 'HEALTHY' : 'ISSUES FOUND'}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <Link to={`/accounts/${account.id}`} className="btn btn-secondary btn-sm">
                        Open Workspace
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
