import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { welfareApi } from '../../services/apiClient';
import type { AccountStatus, WelfareSummary } from '../../types/api';
import { createIdempotencyKey } from '../../utils/idempotency';

interface WelfarePanelProps {
  accountId: string;
  currency: string;
  accountStatus?: AccountStatus;
  permissions: string[];
  onLedgerUpdated: () => Promise<void>;
}

export function WelfarePanel({
  accountId,
  currency,
  accountStatus = 'ACTIVE',
  permissions,
  onLedgerUpdated,
}: WelfarePanelProps) {
  const [summary, setSummary] = useState<WelfareSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [minContrib, setMinContrib] = useState('0.00');
  const [maxAssist, setMaxAssist] = useState('');
  const [waitingDays, setWaitingDays] = useState('0');
  const [allowSelfApproval, setAllowSelfApproval] = useState(false);

  const [contribAmt, setContribAmt] = useState('');
  const [contribMethod, setContribMethod] = useState('MPESA');
  const [contribRef, setContribRef] = useState('');

  const [reqTitle, setReqTitle] = useState('');
  const [reqAmount, setReqAmount] = useState('');
  const [reqDesc, setReqDesc] = useState('');
  const [contribIdempotencyKey, setContribIdempotencyKey] = useState(() => createIdempotencyKey());
  const [savingConfig, setSavingConfig] = useState(false);
  const [submittingContrib, setSubmittingContrib] = useState(false);
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);

  const isAccountActive = accountStatus === 'ACTIVE';
  const canConfigure = permissions.includes('MANAGE_ACCOUNT_SETTINGS');
  const canRecord = permissions.includes('RECORD_TRANSACTION');
  const canApprove = permissions.includes('APPROVE_EXPENSE');
  const canDisburse = permissions.includes('MANAGE_TRANSACTIONS');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await welfareApi.getSummary(accountId);
      setSummary(data);
      setMinContrib(data.rules.minContributionTotal);
      setMaxAssist(data.rules.maxAssistanceAmount ?? '');
      setWaitingDays(String(data.rules.waitingPeriodDays));
      setAllowSelfApproval(data.rules.allowSelfApproval);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load welfare fund data.');
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleSaveConfig(event: FormEvent) {
    event.preventDefault();
    if (savingConfig || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setSavingConfig(true);
    try {
      await welfareApi.upsertConfig(accountId, {
        minContributionTotal: minContrib.trim(),
        maxAssistanceAmount: maxAssist.trim() || null,
        waitingPeriodDays: Number(waitingDays) || 0,
        allowSelfApproval,
      });
      await loadData();
      setFeedback('Welfare eligibility rules updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update welfare rules.');
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleRecordContribution(event: FormEvent) {
    event.preventDefault();
    if (submittingContrib || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setSubmittingContrib(true);
    try {
      await welfareApi.recordContribution(accountId, {
        amount: contribAmt.trim(),
        paymentMethod: contribMethod,
        paymentReference: contribRef.trim() || undefined,
        idempotencyKey: contribIdempotencyKey,
      });
      setContribAmt('');
      setContribRef('');
      setContribIdempotencyKey(createIdempotencyKey());
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback('Welfare contribution recorded and posted to ledger.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record contribution.');
    } finally {
      setSubmittingContrib(false);
    }
  }

  async function handleCreateRequest(event: FormEvent) {
    event.preventDefault();
    if (submittingRequest || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setSubmittingRequest(true);
    try {
      await welfareApi.createRequest(accountId, {
        title: reqTitle.trim(),
        requestedAmount: reqAmount.trim(),
        description: reqDesc.trim(),
      });
      setReqTitle('');
      setReqAmount('');
      setReqDesc('');
      await loadData();
      setFeedback('Welfare assistance request submitted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit welfare request.');
    } finally {
      setSubmittingRequest(false);
    }
  }

  async function handleReview(requestId: string, decision: 'APPROVED' | 'REJECTED') {
    if (busyRequestId || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setBusyRequestId(requestId);
    try {
      await welfareApi.reviewRequest(accountId, requestId, { decision });
      await loadData();
      setFeedback(`Welfare request ${decision.toLowerCase()}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to review welfare request.');
    } finally {
      setBusyRequestId(null);
    }
  }

  async function handleDisburse(requestId: string) {
    if (busyRequestId || !isAccountActive) return;
    const ref = window.prompt('Enter welfare disbursement reference (e.g. MPESA-WEL-001):');
    if (!ref || !ref.trim()) return;
    setError(null);
    setFeedback(null);
    setBusyRequestId(requestId);
    try {
      await welfareApi.disburseRequest(accountId, requestId, {
        paymentMethod: 'MPESA',
        paymentReference: ref.trim(),
        idempotencyKey: createIdempotencyKey(),
      });
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback('Welfare assistance disbursed and posted to ledger.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to disburse welfare request.');
    } finally {
      setBusyRequestId(null);
    }
  }

  if (loading) {
    return <p className="status-banner status-loading">Loading welfare fund…</p>;
  }

  return (
    <section className="card">
      <h2 className="card-title">Welfare &amp; Emergency Fund</h2>
      {feedback && <div className="status-banner status-success">{feedback}</div>}
      {error && (
        <div className="status-banner status-error" role="alert">
          {error}
        </div>
      )}

      {summary && (
        <dl className="metrics-grid">
          <div className="metric">
            <dt>Total Contributed</dt>
            <dd>
              {currency} {summary.totalContributed}
            </dd>
          </div>
          <div className="metric">
            <dt>My Contributions</dt>
            <dd>
              {currency} {summary.myContributed}
            </dd>
          </div>
          <div className="metric">
            <dt>Approved / Disbursed</dt>
            <dd>
              {currency} {summary.totalApproved} / {summary.totalDisbursed}
            </dd>
          </div>
          <div className="metric">
            <dt>Fund Balance</dt>
            <dd>
              {currency} {summary.recordedBalance}
            </dd>
          </div>
        </dl>
      )}

      {canConfigure && isAccountActive && (
        <form className="form-stack subcard" onSubmit={handleSaveConfig}>
          <h3 className="card-title">Eligibility Rules</h3>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="wel-min">Min Contribution ({currency})</label>
              <input
                id="wel-min"
                type="text"
                value={minContrib}
                onChange={(e) => setMinContrib(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="wel-max">Max Assistance ({currency}, optional)</label>
              <input
                id="wel-max"
                type="text"
                value={maxAssist}
                onChange={(e) => setMaxAssist(e.target.value)}
                placeholder="No limit"
              />
            </div>
            <div className="field">
              <label htmlFor="wel-wait">Waiting Period (days)</label>
              <input
                id="wel-wait"
                type="number"
                min={0}
                value={waitingDays}
                onChange={(e) => setWaitingDays(e.target.value)}
              />
            </div>
            <div className="field" style={{ justifyContent: 'center' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <input
                  type="checkbox"
                  checked={allowSelfApproval}
                  onChange={(e) => setAllowSelfApproval(e.target.checked)}
                />
                <span>Allow Self-Approval</span>
              </label>
            </div>
          </div>
          <div>
            <button type="submit" className="btn btn-sm" disabled={savingConfig}>
              {savingConfig ? 'Saving…' : 'Save Eligibility Rules'}
            </button>
          </div>
        </form>
      )}

      {isAccountActive && (
        <div className="form-grid" style={{ marginTop: '1rem' }}>
          {canRecord && (
          <form className="form-stack subcard" onSubmit={handleRecordContribution}>
            <h3 className="card-title">Record Welfare Contribution</h3>
            <div className="field">
              <label htmlFor="wc-amt">Amount ({currency})</label>
              <input
                id="wc-amt"
                type="text"
                value={contribAmt}
                onChange={(e) => {
                  setContribAmt(e.target.value);
                  setContribIdempotencyKey(createIdempotencyKey());
                }}
                placeholder="1000.00"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="wc-method">Method</label>
              <select
                id="wc-method"
                value={contribMethod}
                onChange={(e) => {
                  setContribMethod(e.target.value);
                  setContribIdempotencyKey(createIdempotencyKey());
                }}
              >
                <option value="MPESA">M-Pesa</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="CASH">Cash</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="wc-ref">Reference</label>
              <input
                id="wc-ref"
                type="text"
                value={contribRef}
                onChange={(e) => {
                  setContribRef(e.target.value);
                  setContribIdempotencyKey(createIdempotencyKey());
                }}
              />
            </div>
            <button type="submit" className="btn btn-sm" disabled={submittingContrib}>
              {submittingContrib ? 'Posting…' : 'Post Contribution'}
            </button>
          </form>
        )}

        <form className="form-stack subcard" onSubmit={handleCreateRequest}>
          <h3 className="card-title">Request Welfare Assistance</h3>
          <div className="field">
            <label htmlFor="wr-title">Title</label>
            <input
              id="wr-title"
              type="text"
              value={reqTitle}
              onChange={(e) => setReqTitle(e.target.value)}
              placeholder="Medical emergency"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="wr-amt">Requested Amount ({currency})</label>
            <input
              id="wr-amt"
              type="text"
              value={reqAmount}
              onChange={(e) => setReqAmount(e.target.value)}
              placeholder="10000.00"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="wr-desc">Details</label>
            <input
              id="wr-desc"
              type="text"
              value={reqDesc}
              onChange={(e) => setReqDesc(e.target.value)}
              placeholder="Hospital bill support"
              required
            />
          </div>
          <button type="submit" className="btn btn-sm" disabled={submittingRequest}>
            {submittingRequest ? 'Submitting…' : 'Submit Request'}
          </button>
        </form>
        </div>
      )}

      {summary && summary.requests.length > 0 && (
        <>
          <h3 className="card-title" style={{ marginTop: '1.25rem' }}>
            Assistance Requests ({summary.requests.length})
          </h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Beneficiary</th>
                  <th>Title</th>
                  <th>Requested</th>
                  <th>Approved</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {summary.requests.map((r) => (
                  <tr key={r.id}>
                    <td>{r.beneficiary.fullName}</td>
                    <td>{r.title}</td>
                    <td>
                      {currency} {r.requestedAmount}
                    </td>
                    <td>{r.approvedAmount ? `${currency} ${r.approvedAmount}` : '—'}</td>
                    <td>
                      <span className="pill">{r.status}</span>
                    </td>
                    <td>
                      <div className="action-row">
                        {canApprove && r.status === 'PENDING_APPROVAL' && isAccountActive && (
                          <>
                            <button
                              type="button"
                              className="btn btn-sm"
                              disabled={busyRequestId === r.id}
                              onClick={() => void handleReview(r.id, 'APPROVED')}
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              disabled={busyRequestId === r.id}
                              onClick={() => void handleReview(r.id, 'REJECTED')}
                            >
                              Reject
                            </button>
                          </>
                        )}
                        {canDisburse && r.status === 'APPROVED' && isAccountActive && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={busyRequestId === r.id}
                            onClick={() => void handleDisburse(r.id)}
                          >
                            {busyRequestId === r.id ? 'Disbursing…' : 'Disburse'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
