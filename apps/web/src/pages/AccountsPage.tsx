import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { accountsApi } from '../services/apiClient';
import type {
  AccountType,
  ContributionVisibility,
  FinancialAccountSummary,
  ReconciliationPolicy,
} from '../types/api';

const ACCOUNT_TYPES: Array<{ value: AccountType; label: string }> = [
  { value: 'FUNDRAISING', label: 'Fundraising / Harambee' },
  { value: 'SHARE_SAVINGS', label: 'Share-Based Savings' },
  { value: 'SAVINGS_LENDING', label: 'Savings & Lending' },
  { value: 'WELFARE_EMERGENCY', label: 'Welfare / Emergency Fund' },
  { value: 'CUSTOM', label: 'Custom Account' },
];

export function AccountsPage() {
  const { activeGroup } = useAuth();

  const [accounts, setAccounts] = useState<FinancialAccountSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [accountType, setAccountType] = useState<AccountType>('FUNDRAISING');
  const [purpose, setPurpose] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<ContributionVisibility>('TRANSPARENT');
  const [reconciliationPolicy, setReconciliationPolicy] = useState<ReconciliationPolicy>(
    'EXTERNAL_RECONCILIATION_OPTIONAL',
  );
  const [creating, setCreating] = useState(false);

  const canCreate = activeGroup?.permissions.includes('MANAGE_ACCOUNT_SETTINGS') ?? false;

  const loadAccounts = useCallback(async () => {
    if (!activeGroup) {
      setAccounts([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const list = await accountsApi.listByGroup(activeGroup.id);
      setAccounts(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load financial accounts.');
    } finally {
      setLoading(false);
    }
  }, [activeGroup]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    if (!activeGroup) return;
    setError(null);
    setFeedback(null);

    if (name.trim().length < 2) {
      setError('Account name must be at least 2 characters.');
      return;
    }

    setCreating(true);
    try {
      const created = await accountsApi.create(activeGroup.id, {
        name: name.trim(),
        accountType,
        purpose: purpose.trim() || undefined,
        description: description.trim() || undefined,
        currency: activeGroup.currency,
        contributionVisibility: visibility,
        reconciliationPolicy,
      });
      setName('');
      setPurpose('');
      setDescription('');
      setShowCreate(false);
      await loadAccounts();
      setFeedback(`Financial account "${created.name}" created with default double-entry ledger.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create financial account.');
    } finally {
      setCreating(false);
    }
  }

  if (!activeGroup) {
    return (
      <section className="card">
        <h2 className="card-title">Financial Accounts</h2>
        <p className="body-copy">
          Select or create a group first to view or create financial accounts.
        </p>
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
      {feedback && <div className="status-banner status-success">{feedback}</div>}
      {error && (
        <div className="status-banner status-error" role="alert">
          {error}
        </div>
      )}

      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Financial Accounts — {activeGroup.name}</h2>
            <p className="card-subtitle">
              Only accounts where you hold explicit account access are listed here. Balances are
              derived from posted double-entry journal lines.
            </p>
          </div>
          {canCreate && (
            <button type="button" className="btn" onClick={() => setShowCreate((prev) => !prev)}>
              {showCreate ? 'Cancel' : 'Create Financial Account'}
            </button>
          )}
        </div>

        {showCreate && canCreate && (
          <form className="form-stack subcard" onSubmit={handleCreate}>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="acct-name">Account name</label>
                <input
                  id="acct-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Medical Emergency Harambee"
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="acct-type">Account type</label>
                <select
                  id="acct-type"
                  value={accountType}
                  onChange={(e) => setAccountType(e.target.value as AccountType)}
                >
                  {ACCOUNT_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="acct-visibility">Contribution visibility</label>
                <select
                  id="acct-visibility"
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value as ContributionVisibility)}
                >
                  <option value="TRANSPARENT">Transparent (member details visible)</option>
                  <option value="PRIVATE">Private (aggregates + own only)</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="acct-recon-policy">External reconciliation policy</label>
                <select
                  id="acct-recon-policy"
                  value={reconciliationPolicy}
                  onChange={(e) => setReconciliationPolicy(e.target.value as ReconciliationPolicy)}
                >
                  <option value="INTERNAL_ONLY">Internal ledger only (cash / no statements)</option>
                  <option value="EXTERNAL_RECONCILIATION_OPTIONAL">
                    External reconciliation optional
                  </option>
                  <option value="EXTERNAL_RECONCILIATION_REQUIRED">
                    External reconciliation required
                  </option>
                </select>
              </div>
            </div>
            <div className="field">
              <label htmlFor="acct-purpose">Purpose</label>
              <input
                id="acct-purpose"
                type="text"
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder="Raise funds for community medical support"
              />
            </div>
            <div className="field">
              <label htmlFor="acct-desc">Description</label>
              <textarea
                id="acct-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Governance and accounting notes"
              />
            </div>
            <div>
              <button type="submit" className="btn" disabled={creating}>
                {creating ? 'Creating…' : 'Save Financial Account'}
              </button>
            </div>
          </form>
        )}

        {loading ? (
          <p className="status-banner status-loading">Loading financial accounts…</p>
        ) : accounts.length === 0 ? (
          <p className="card-subtitle">
            No accessible financial accounts found in {activeGroup.name}.
          </p>
        ) : (
          <div className="group-cards">
            {accounts.map((acct) => (
              <article key={acct.id} className="group-card">
                <div className="group-card-head">
                  <div>
                    <h3 className="group-card-title">{acct.name}</h3>
                    <p className="card-subtitle">
                      {acct.accountType.replace(/_/g, ' ')} · {acct.status}
                    </p>
                  </div>
                  <span className="pill">{acct.currentUserRole.name}</span>
                </div>

                <dl className="metrics-grid">
                  <div className="metric">
                    <dt>Recorded Balance</dt>
                    <dd>
                      {acct.currency} {acct.recordedBalance}
                    </dd>
                  </div>
                  <div className="metric">
                    <dt>Posted Txns</dt>
                    <dd>{acct.postedTransactionCount}</dd>
                  </div>
                </dl>

                {acct.purpose && <p className="body-copy">{acct.purpose}</p>}

                <div className="action-row">
                  <Link to={`/accounts/${acct.id}`} className="btn btn-sm">
                    Open Ledger &amp; Details
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
