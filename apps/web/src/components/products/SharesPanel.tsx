import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { sharesApi } from '../../services/apiClient';
import type {
  AccountStatus,
  DistributionItem,
  ShareSummary,
  ShareTransactionItem,
} from '../../types/api';
import { createIdempotencyKey } from '../../utils/idempotency';

interface SharesPanelProps {
  accountId: string;
  currency: string;
  accountStatus?: AccountStatus;
  permissions: string[];
  onLedgerUpdated: () => Promise<void>;
}

export function SharesPanel({
  accountId,
  currency,
  accountStatus = 'ACTIVE',
  permissions,
  onLedgerUpdated,
}: SharesPanelProps) {
  const [summary, setSummary] = useState<ShareSummary | null>(null);
  const [transactions, setTransactions] = useState<ShareTransactionItem[]>([]);
  const [distributions, setDistributions] = useState<DistributionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [shareValue, setShareValue] = useState('1000.00');
  const [minShares, setMinShares] = useState('1');
  const [allowRedemption, setAllowRedemption] = useState(false);
  const [allowTransfer, setAllowTransfer] = useState(false);

  const [buyShares, setBuyShares] = useState('');
  const [buyMethod, setBuyMethod] = useState('MPESA');
  const [buyRef, setBuyRef] = useState('');

  const [redeemSharesCount, setRedeemSharesCount] = useState('');
  const [redeemMethod, setRedeemMethod] = useState('BANK_TRANSFER');
  const [redeemReason, setRedeemReason] = useState('');

  const [distIncome, setDistIncome] = useState('');
  const [distExpenses, setDistExpenses] = useState('0.00');
  const [distAmount, setDistAmount] = useState('');
  const [buyIdempotencyKey, setBuyIdempotencyKey] = useState(() => createIdempotencyKey());
  const [redeemIdempotencyKey, setRedeemIdempotencyKey] = useState(() => createIdempotencyKey());
  const [savingConfig, setSavingConfig] = useState(false);
  const [buying, setBuying] = useState(false);
  const [redeeming, setRedeeming] = useState(false);
  const [creatingDist, setCreatingDist] = useState(false);
  const [busyDistId, setBusyDistId] = useState<string | null>(null);

  const isAccountActive = accountStatus === 'ACTIVE';
  const canConfigure = permissions.includes('MANAGE_ACCOUNT_SETTINGS');
  const canManageShares = permissions.includes('MANAGE_SHARES');
  const canApprove = permissions.includes('APPROVE_EXPENSE');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sumData, txList, distList] = await Promise.all([
        sharesApi.getSummary(accountId),
        sharesApi.listTransactions(accountId),
        sharesApi.listDistributions(accountId),
      ]);
      setSummary(sumData);
      setTransactions(txList);
      setDistributions(distList);
      if (sumData.configuration) {
        setShareValue(sumData.configuration.shareValue);
        setMinShares(String(sumData.configuration.minShares));
        setAllowRedemption(sumData.configuration.allowRedemption);
        setAllowTransfer(sumData.configuration.allowTransfer);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load share data.');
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
      await sharesApi.upsertConfiguration(accountId, {
        shareValue: shareValue.trim(),
        minShares: Number(minShares) || 1,
        allowRedemption,
        allowTransfer,
      });
      await loadData();
      setFeedback('Share configuration saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save share configuration.');
    } finally {
      setSavingConfig(false);
    }
  }

  async function handlePurchase(event: FormEvent) {
    event.preventDefault();
    if (buying || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setBuying(true);
    try {
      await sharesApi.purchase(accountId, {
        shares: buyShares.trim(),
        paymentMethod: buyMethod,
        paymentReference: buyRef.trim() || undefined,
        idempotencyKey: buyIdempotencyKey,
      });
      setBuyShares('');
      setBuyRef('');
      setBuyIdempotencyKey(createIdempotencyKey());
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback('Share purchase recorded and posted to ledger.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to purchase shares.');
    } finally {
      setBuying(false);
    }
  }

  async function handleRedeem(event: FormEvent) {
    event.preventDefault();
    if (redeeming || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setRedeeming(true);
    try {
      await sharesApi.redeem(accountId, {
        shares: redeemSharesCount.trim(),
        paymentMethod: redeemMethod,
        reason: redeemReason.trim(),
        idempotencyKey: redeemIdempotencyKey,
      });
      setRedeemSharesCount('');
      setRedeemReason('');
      setRedeemIdempotencyKey(createIdempotencyKey());
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback('Share redemption recorded and posted to ledger.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to redeem shares.');
    } finally {
      setRedeeming(false);
    }
  }

  async function handleCreateDistribution(event: FormEvent) {
    event.preventDefault();
    if (creatingDist || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setCreatingDist(true);
    try {
      await sharesApi.createDistribution(accountId, {
        totalIncome: distIncome.trim(),
        totalExpenses: distExpenses.trim(),
        distributedAmount: distAmount.trim(),
      });
      setDistIncome('');
      setDistAmount('');
      await loadData();
      setFeedback('Surplus distribution calculated and queued for approval.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create distribution.');
    } finally {
      setCreatingDist(false);
    }
  }

  async function handleApproveDistribution(distributionId: string) {
    if (busyDistId || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setBusyDistId(distributionId);
    try {
      await sharesApi.approveDistribution(accountId, distributionId, {
        paymentMethod: 'BANK_TRANSFER',
      });
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback('Distribution approved and posted to ledger.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to approve distribution.');
    } finally {
      setBusyDistId(null);
    }
  }

  if (loading) {
    return <p className="status-banner status-loading">Loading share-based savings…</p>;
  }

  return (
    <section className="card">
      <h2 className="card-title">Share-Based Savings</h2>
      {feedback && <div className="status-banner status-success">{feedback}</div>}
      {error && (
        <div className="status-banner status-error" role="alert">
          {error}
        </div>
      )}

      {summary && (
        <dl className="metrics-grid">
          <div className="metric">
            <dt>Share Price</dt>
            <dd>
              {summary.configuration
                ? `${currency} ${summary.configuration.shareValue}`
                : 'Not configured'}
            </dd>
          </div>
          <div className="metric">
            <dt>Total Group Shares</dt>
            <dd>{summary.totalShares}</dd>
          </div>
          <div className="metric">
            <dt>Total Share Capital</dt>
            <dd>
              {currency} {summary.totalShareValue}
            </dd>
          </div>
          <div className="metric">
            <dt>My Shares</dt>
            <dd>
              {summary.myShares} ({currency} {summary.myShareValue})
            </dd>
          </div>
        </dl>
      )}

      {canConfigure && (
        <form className="form-stack subcard" onSubmit={handleSaveConfig}>
          <h3 className="card-title">Share Rules Configuration</h3>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="sh-val">Share Price ({currency})</label>
              <input
                id="sh-val"
                type="text"
                value={shareValue}
                onChange={(e) => setShareValue(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="sh-min">Minimum Shares</label>
              <input
                id="sh-min"
                type="number"
                min={1}
                value={minShares}
                onChange={(e) => setMinShares(e.target.value)}
                required
              />
            </div>
            <div className="field" style={{ justifyContent: 'center' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <input
                  type="checkbox"
                  checked={allowRedemption}
                  onChange={(e) => setAllowRedemption(e.target.checked)}
                />
                <span>Allow Share Redemption</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <input
                  type="checkbox"
                  checked={allowTransfer}
                  onChange={(e) => setAllowTransfer(e.target.checked)}
                />
                <span>Allow Share Transfer</span>
              </label>
            </div>
          </div>
          <div>
            <button type="submit" className="btn btn-sm" disabled={savingConfig || !isAccountActive}>
              {savingConfig ? 'Saving…' : 'Save Share Configuration'}
            </button>
          </div>
        </form>
      )}

      {canManageShares && isAccountActive && (
        <div className="form-grid" style={{ marginTop: '1rem' }}>
          <form className="form-stack subcard" onSubmit={handlePurchase}>
            <h3 className="card-title">Record Share Purchase</h3>
            <div className="field">
              <label htmlFor="sh-buy">Number of Shares</label>
              <input
                id="sh-buy"
                type="text"
                value={buyShares}
                onChange={(e) => {
                  setBuyShares(e.target.value);
                  setBuyIdempotencyKey(createIdempotencyKey());
                }}
                placeholder="5"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="sh-buy-method">Payment Method</label>
              <select
                id="sh-buy-method"
                value={buyMethod}
                onChange={(e) => setBuyMethod(e.target.value)}
              >
                <option value="MPESA">M-Pesa</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="CASH">Cash</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="sh-buy-ref">Reference</label>
              <input
                id="sh-buy-ref"
                type="text"
                value={buyRef}
                onChange={(e) => {
                  setBuyRef(e.target.value);
                  setBuyIdempotencyKey(createIdempotencyKey());
                }}
                placeholder="MPESA-SHR-001"
              />
            </div>
            <button type="submit" className="btn btn-sm" disabled={buying}>
              {buying ? 'Purchasing…' : 'Purchase Shares'}
            </button>
          </form>

          <form className="form-stack subcard" onSubmit={handleCreateDistribution}>
            <h3 className="card-title">Propose Surplus Distribution</h3>
            <div className="field">
              <label htmlFor="dist-inc">Total Income ({currency})</label>
              <input
                id="dist-inc"
                type="text"
                value={distIncome}
                onChange={(e) => setDistIncome(e.target.value)}
                placeholder="50000.00"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="dist-exp">Total Expenses ({currency})</label>
              <input
                id="dist-exp"
                type="text"
                value={distExpenses}
                onChange={(e) => setDistExpenses(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="dist-amt">Amount to Distribute ({currency})</label>
              <input
                id="dist-amt"
                type="text"
                value={distAmount}
                onChange={(e) => setDistAmount(e.target.value)}
                placeholder="40000.00"
                required
              />
            </div>
            <button type="submit" className="btn btn-sm" disabled={creatingDist}>
              {creatingDist ? 'Calculating…' : 'Calculate Distribution'}
            </button>
          </form>
        </div>
      )}

      {canManageShares && isAccountActive && summary?.configuration?.allowRedemption && (
        <form className="form-stack subcard" onSubmit={handleRedeem} style={{ marginTop: '1rem' }}>
          <h3 className="card-title">Redeem Shares</h3>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="sh-red-count">Shares to Redeem</label>
              <input
                id="sh-red-count"
                type="text"
                value={redeemSharesCount}
                onChange={(e) => {
                  setRedeemSharesCount(e.target.value);
                  setRedeemIdempotencyKey(createIdempotencyKey());
                }}
                placeholder="2"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="sh-red-method">Payout Method</label>
              <select
                id="sh-red-method"
                value={redeemMethod}
                onChange={(e) => setRedeemMethod(e.target.value)}
              >
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="MPESA">M-Pesa</option>
                <option value="CASH">Cash</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="sh-red-reason">Reason</label>
              <input
                id="sh-red-reason"
                type="text"
                value={redeemReason}
                onChange={(e) => setRedeemReason(e.target.value)}
                placeholder="Member partial exit"
                required
              />
            </div>
          </div>
          <div>
            <button type="submit" className="btn btn-secondary btn-sm" disabled={redeeming}>
              {redeeming ? 'Redeeming…' : 'Redeem Shares'}
            </button>
          </div>
        </form>
      )}

      {summary && summary.shareholdings.length > 0 && (
        <>
          <h3 className="card-title" style={{ marginTop: '1.25rem' }}>
            Member Shareholdings
          </h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Total Shares</th>
                  <th>Total Value</th>
                </tr>
              </thead>
              <tbody>
                {summary.shareholdings.map((sh) => (
                  <tr key={sh.id}>
                    <td>{sh.user.fullName}</td>
                    <td>{sh.totalShares}</td>
                    <td>
                      {currency} {sh.totalValue}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {distributions.length > 0 && (
        <>
          <h3 className="card-title" style={{ marginTop: '1.25rem' }}>
            Surplus Distributions ({distributions.length})
          </h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Surplus</th>
                  <th>Distributed</th>
                  <th>Allocations</th>
                  <th>Status</th>
                  {canApprove && <th>Action</th>}
                </tr>
              </thead>
              <tbody>
                {distributions.map((d) => (
                  <tr key={d.id}>
                    <td>
                      {currency} {d.distributableSurplus}
                    </td>
                    <td>
                      {currency} {d.distributedAmount}
                    </td>
                    <td>{d.allocations.length} members</td>
                    <td>
                      <span className="pill">{d.status}</span>
                    </td>
                    {canApprove && (
                      <td>
                        {d.status === 'PENDING_APPROVAL' && isAccountActive && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={busyDistId === d.id}
                            onClick={() => void handleApproveDistribution(d.id)}
                          >
                            {busyDistId === d.id ? 'Approving…' : 'Approve & Post'}
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {transactions.length > 0 && (
        <>
          <h3 className="card-title" style={{ marginTop: '1.25rem' }}>
            Share Transactions ({transactions.length})
          </h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Type</th>
                  <th>Shares</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {transactions.map((t) => (
                  <tr key={t.id}>
                    <td>{t.user.fullName}</td>
                    <td>{t.type}</td>
                    <td>{t.shares}</td>
                    <td>
                      {currency} {t.totalAmount}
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
