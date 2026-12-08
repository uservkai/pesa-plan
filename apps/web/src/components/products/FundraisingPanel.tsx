import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { fundraisingApi } from '../../services/apiClient';
import type {
  AccountStatus,
  ContributionItem,
  FundraisingSummary,
  PledgeItem,
} from '../../types/api';
import { createIdempotencyKey } from '../../utils/idempotency';

interface FundraisingPanelProps {
  accountId: string;
  currency: string;
  accountStatus?: AccountStatus;
  permissions: string[];
  onLedgerUpdated: () => Promise<void>;
}

export function FundraisingPanel({
  accountId,
  currency,
  accountStatus = 'ACTIVE',
  permissions,
  onLedgerUpdated,
}: FundraisingPanelProps) {
  const [summary, setSummary] = useState<FundraisingSummary | null>(null);
  const [pledges, setPledges] = useState<PledgeItem[]>([]);
  const [contributions, setContributions] = useState<ContributionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Campaign form
  const [targetAmount, setTargetAmount] = useState('');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState('');

  // Pledge form
  const [pledgerName, setPledgerName] = useState('');
  const [pledgeAmount, setPledgeAmount] = useState('');
  const [pledgeDesc, setPledgeDesc] = useState('');

  // Contribution form
  const [contribPledgeId, setContribPledgeId] = useState('');
  const [contribName, setContribName] = useState('');
  const [contribAmount, setContribAmount] = useState('');
  const [contribMethod, setContribMethod] = useState('MPESA');
  const [contribRef, setContribRef] = useState('');
  const [contribIdempotencyKey, setContribIdempotencyKey] = useState(() => createIdempotencyKey());
  const [contribTxDate, setContribTxDate] = useState<string | null>(null);

  const [savingCampaign, setSavingCampaign] = useState(false);
  const [submittingPledge, setSubmittingPledge] = useState(false);
  const [submittingContrib, setSubmittingContrib] = useState(false);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  const isAccountActive = accountStatus === 'ACTIVE';
  const canManageSettings = permissions.includes('MANAGE_ACCOUNT_SETTINGS');
  const canRecord = permissions.includes('RECORD_TRANSACTION');
  const canManageTx = permissions.includes('MANAGE_TRANSACTIONS');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sumData, pledgeList, contribList] = await Promise.all([
        fundraisingApi.getSummary(accountId),
        fundraisingApi.listPledges(accountId),
        fundraisingApi.listContributions(accountId),
      ]);
      setSummary(sumData);
      setPledges(pledgeList);
      setContributions(contribList);
      if (sumData.campaign) {
        setTargetAmount(sumData.campaign.targetAmount);
        setStartDate(sumData.campaign.startDate.slice(0, 10));
        setEndDate(sumData.campaign.endDate ? sumData.campaign.endDate.slice(0, 10) : '');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load fundraising data.');
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleSaveCampaign(event: FormEvent) {
    event.preventDefault();
    if (savingCampaign || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setSavingCampaign(true);
    try {
      await fundraisingApi.upsertCampaign(accountId, {
        targetAmount: targetAmount.trim(),
        startDate: new Date(`${startDate}T00:00:00.000Z`).toISOString(),
        endDate: endDate ? new Date(`${endDate}T23:59:59.000Z`).toISOString() : null,
      });
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback('Fundraising campaign target saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save campaign.');
    } finally {
      setSavingCampaign(false);
    }
  }

  async function handleCreatePledge(event: FormEvent) {
    event.preventDefault();
    if (submittingPledge || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setSubmittingPledge(true);
    try {
      await fundraisingApi.createPledge(accountId, {
        pledgerName: pledgerName.trim() || undefined,
        amount: pledgeAmount.trim(),
        description: pledgeDesc.trim() || undefined,
      });
      setPledgerName('');
      setPledgeAmount('');
      setPledgeDesc('');
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback('Pledge recorded (pledges do not increase cash balance until contributed).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record pledge.');
    } finally {
      setSubmittingPledge(false);
    }
  }

  function resetContribKey() {
    setContribIdempotencyKey(createIdempotencyKey());
    setContribTxDate(null);
  }

  async function handleRecordContribution(event: FormEvent) {
    event.preventDefault();
    if (submittingContrib || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setSubmittingContrib(true);
    const txDate = contribTxDate ?? new Date().toISOString();
    if (!contribTxDate) {
      setContribTxDate(txDate);
    }
    try {
      await fundraisingApi.recordContribution(accountId, {
        pledgeId: contribPledgeId || undefined,
        contributorName: contribName.trim() || undefined,
        amount: contribAmount.trim(),
        paymentMethod: contribMethod,
        paymentReference: contribRef.trim() || undefined,
        transactionDate: txDate,
        idempotencyKey: contribIdempotencyKey,
      });
      setContribPledgeId('');
      setContribName('');
      setContribAmount('');
      setContribRef('');
      resetContribKey();
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback('Contribution recorded and posted to double-entry ledger.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record contribution.');
    } finally {
      setSubmittingContrib(false);
    }
  }

  async function handleReverseContribution(contributionId: string) {
    if (busyActionId || !isAccountActive) return;
    const reason = window.prompt('Reason for reversing this contribution:');
    if (!reason || reason.trim().length < 3) return;
    setError(null);
    setFeedback(null);
    setBusyActionId(contributionId);
    try {
      await fundraisingApi.reverseContribution(accountId, contributionId, reason.trim());
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback('Contribution reversed in ledger and pledge fulfilment updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reverse contribution.');
    } finally {
      setBusyActionId(null);
    }
  }

  async function handleCancelPledge(pledgeId: string) {
    if (busyActionId || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setBusyActionId(pledgeId);
    try {
      await fundraisingApi.cancelPledge(accountId, pledgeId);
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback('Pledge cancelled.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel pledge.');
    } finally {
      setBusyActionId(null);
    }
  }

  if (loading) {
    return <p className="status-banner status-loading">Loading fundraising campaign…</p>;
  }

  return (
    <section className="card">
      <h2 className="card-title">Fundraising / Harambee Dashboard</h2>
      {summary && !summary.canViewIndividualContributions && (
        <p className="card-subtitle">
          Private contribution visibility is enabled: showing aggregate campaign totals and your own
          pledges/contributions.
        </p>
      )}
      {feedback && <div className="status-banner status-success">{feedback}</div>}
      {error && (
        <div className="status-banner status-error" role="alert">
          {error}
        </div>
      )}

      {summary && (
        <dl className="metrics-grid">
          <div className="metric">
            <dt>Target</dt>
            <dd>
              {Number(summary.targetAmount) > 0
                ? `${currency} ${summary.targetAmount}`
                : 'Target not set'}
            </dd>
          </div>
          <div className="metric">
            <dt>Total Pledged</dt>
            <dd>
              {currency} {summary.totalPledged}
            </dd>
          </div>
          <div className="metric">
            <dt>Total Received</dt>
            <dd>
              {currency} {summary.totalReceived}
            </dd>
          </div>
          <div className="metric">
            <dt>Outstanding Pledges</dt>
            <dd>
              {currency} {summary.outstandingPledges}
            </dd>
          </div>
          <div className="metric">
            <dt>Approved / Paid Expenses</dt>
            <dd>
              {currency} {summary.totalApprovedExpenses} / {summary.totalPaidExpenses}
            </dd>
          </div>
          <div className="metric">
            <dt>Progress</dt>
            <dd>
              {summary.completionPercentage !== null
                ? `${summary.completionPercentage}%`
                : 'Target not set'}
            </dd>
          </div>
        </dl>
      )}

      {canManageSettings && isAccountActive && (
        <form className="form-stack subcard" onSubmit={handleSaveCampaign}>
          <h3 className="card-title">Campaign Target &amp; Dates</h3>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="fr-target">Target ({currency})</label>
              <input
                id="fr-target"
                type="text"
                value={targetAmount}
                onChange={(e) => setTargetAmount(e.target.value)}
                placeholder="500000.00"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="fr-start">Start Date</label>
              <input
                id="fr-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="fr-end">Deadline (optional)</label>
              <input
                id="fr-end"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
          </div>
          <div>
            <button type="submit" className="btn btn-sm" disabled={savingCampaign}>
              {savingCampaign ? 'Saving…' : 'Save Campaign'}
            </button>
          </div>
        </form>
      )}

      {isAccountActive && (
        <div className="form-grid" style={{ marginTop: '1rem' }}>
          <form className="form-stack subcard" onSubmit={handleCreatePledge}>
          <h3 className="card-title">Record Pledge</h3>
          <div className="field">
            <label htmlFor="pl-name">Pledger Name (optional for self)</label>
            <input
              id="pl-name"
              type="text"
              value={pledgerName}
              onChange={(e) => setPledgerName(e.target.value)}
              placeholder="Amina Wanjiku"
            />
          </div>
          <div className="field">
            <label htmlFor="pl-amt">Pledge Amount ({currency})</label>
            <input
              id="pl-amt"
              type="text"
              value={pledgeAmount}
              onChange={(e) => setPledgeAmount(e.target.value)}
              placeholder="10000.00"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="pl-desc">Note</label>
            <input
              id="pl-desc"
              type="text"
              value={pledgeDesc}
              onChange={(e) => setPledgeDesc(e.target.value)}
              placeholder="Medical support pledge"
            />
          </div>
          <button type="submit" className="btn btn-sm" disabled={submittingPledge}>
            {submittingPledge ? 'Submitting…' : 'Submit Pledge'}
          </button>
        </form>

        {canRecord && (
          <form className="form-stack subcard" onSubmit={handleRecordContribution}>
            <h3 className="card-title">Record Contribution</h3>
            <div className="field">
              <label htmlFor="ct-pledge">Linked Pledge (optional)</label>
              <select
                id="ct-pledge"
                value={contribPledgeId}
                onChange={(e) => {
                  setContribPledgeId(e.target.value);
                  resetContribKey();
                }}
              >
                <option value="">Direct contribution (no pledge)</option>
                {pledges
                  .filter((p) => p.status !== 'CANCELLED' && p.status !== 'FULFILLED')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.pledgerName} ({p.fulfilledAmount} / {p.amount})
                    </option>
                  ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ct-name">Contributor Name (optional)</label>
              <input
                id="ct-name"
                type="text"
                value={contribName}
                onChange={(e) => {
                  setContribName(e.target.value);
                  resetContribKey();
                }}
                placeholder="Defaults to your name"
              />
            </div>
            <div className="field">
              <label htmlFor="ct-amt">Amount ({currency})</label>
              <input
                id="ct-amt"
                type="text"
                value={contribAmount}
                onChange={(e) => {
                  setContribAmount(e.target.value);
                  resetContribKey();
                }}
                placeholder="5000.00"
                required
              />
            </div>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="ct-method">Method</label>
                <select
                  id="ct-method"
                  value={contribMethod}
                  onChange={(e) => {
                    setContribMethod(e.target.value);
                    resetContribKey();
                  }}
                >
                  <option value="MPESA">M-Pesa</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="CASH">Cash</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="ct-ref">Payment Ref</label>
                <input
                  id="ct-ref"
                  type="text"
                  value={contribRef}
                  onChange={(e) => {
                    setContribRef(e.target.value);
                    resetContribKey();
                  }}
                  placeholder="MPESA-REF"
                />
              </div>
            </div>
            <button type="submit" className="btn btn-sm" disabled={submittingContrib}>
              {submittingContrib ? 'Posting…' : 'Post Contribution'}
            </button>
          </form>
        )}
        </div>
      )}

      <h3 className="card-title" style={{ marginTop: '1.25rem' }}>
        Pledges ({pledges.length})
      </h3>
      {pledges.length === 0 ? (
        <p className="card-subtitle">No pledges recorded yet.</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Pledger</th>
                <th>Pledged</th>
                <th>Fulfilled</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {pledges.map((p) => (
                <tr key={p.id}>
                  <td>{p.pledgerName}</td>
                  <td>
                    {p.currency} {p.amount}
                  </td>
                  <td>
                    {p.currency} {p.fulfilledAmount}
                  </td>
                  <td>
                    <span className="pill">{p.status}</span>
                  </td>
                  <td>
                    {p.status === 'PENDING' && isAccountActive && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={busyActionId === p.id}
                        onClick={() => void handleCancelPledge(p.id)}
                      >
                        {busyActionId === p.id ? 'Cancelling…' : 'Cancel'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3 className="card-title" style={{ marginTop: '1.25rem' }}>
        Contributions ({contributions.length})
      </h3>
      {contributions.length === 0 ? (
        <p className="card-subtitle">No contributions recorded yet.</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Contributor</th>
                <th>Amount</th>
                <th>Method / Ref</th>
                <th>Status</th>
                {canManageTx && <th>Action</th>}
              </tr>
            </thead>
            <tbody>
              {contributions.map((c) => (
                <tr key={c.id}>
                  <td>{c.contributorName ?? 'Member'}</td>
                  <td>
                    {c.currency} {c.amount}
                    {c.pledgeId &&
                      c.unallocatedAmount &&
                      Number(c.unallocatedAmount) > 0 && (
                        <div className="card-subtitle">
                          Pledge: {c.currency} {c.allocatedToPledgeAmount ?? '0.00'} · Excess:{' '}
                          {c.currency} {c.unallocatedAmount}
                        </div>
                      )}
                  </td>
                  <td>
                    {c.paymentMethod} {c.paymentReference ? `(${c.paymentReference})` : ''}
                  </td>
                  <td>
                    <span className="pill">{c.verificationStatus}</span>
                  </td>
                  {canManageTx && (
                    <td>
                      {c.verificationStatus !== 'REVERSED' && isAccountActive && (
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          disabled={busyActionId === c.id}
                          onClick={() => void handleReverseContribution(c.id)}
                        >
                          {busyActionId === c.id ? 'Reversing…' : 'Reverse'}
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
