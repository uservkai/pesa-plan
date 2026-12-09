import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { accountsApi, sharesApi } from '../../services/apiClient';
import type {
  AccountMemberItem,
  AccountStatus,
  ContributionArrangementItem,
  ContributionObligationItem,
  ContributionPaymentItem,
  DistributionItem,
  InvestmentPeriodItem,
  ObligationPenaltyItem,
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
  const [periods, setPeriods] = useState<InvestmentPeriodItem[]>([]);
  const [arrangements, setArrangements] = useState<ContributionArrangementItem[]>([]);
  const [obligations, setObligations] = useState<ContributionObligationItem[]>([]);
  const [payments, setPayments] = useState<ContributionPaymentItem[]>([]);
  const [penalties, setPenalties] = useState<ObligationPenaltyItem[]>([]);
  const [members, setMembers] = useState<AccountMemberItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Share rules configuration state
  const [shareValue, setShareValue] = useState('1000.00');
  const [minShares, setMinShares] = useState('1');
  const [allowRedemption, setAllowRedemption] = useState(false);
  const [allowTransfer, setAllowTransfer] = useState(false);
  const [allowMemberSelfPurchase, setAllowMemberSelfPurchase] = useState(false);
  const [allowMemberPaymentSubmission, setAllowMemberPaymentSubmission] = useState(false);
  const [investmentPeriodDuration, setInvestmentPeriodDuration] = useState('ANNUALLY');
  const [contributionAmount, setContributionAmount] = useState('2000.00');
  const [contributionFrequency, setContributionFrequency] = useState('MONTHLY');
  const [contributionDueDay, setContributionDueDay] = useState('5');
  const [contributionGraceDays, setContributionGraceDays] = useState('5');
  const [penaltiesEnabled, setPenaltiesEnabled] = useState(false);
  const [penaltyType, setPenaltyType] = useState<'FIXED' | 'PERCENTAGE'>('FIXED');
  const [penaltyAmount, setPenaltyAmount] = useState('100.00');
  const [distributionMethod, setDistributionMethod] = useState('TIME_WEIGHTED_SHARES');
  const [liquidityReservePercent, setLiquidityReservePercent] = useState('10.00');
  const [maxLendingPercent, setMaxLendingPercent] = useState('80.00');

  // Investment period form
  const [periodName, setPeriodName] = useState('');
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');

  // Share purchase form
  const [buyUserId, setBuyUserId] = useState('');
  const [buyShares, setBuyShares] = useState('');
  const [buyMethod, setBuyMethod] = useState('MPESA');
  const [buyRef, setBuyRef] = useState('');
  const [buyDate, setBuyDate] = useState('');
  const [buyNotes, setBuyNotes] = useState('');

  // Arrangement form
  const [arrUserId, setArrUserId] = useState('');
  const [arrAmount, setArrAmount] = useState('2000.00');
  const [arrFreq, setArrFreq] = useState('MONTHLY');
  const [arrDueDay, setArrDueDay] = useState('5');
  const [arrStartDate, setArrStartDate] = useState('');
  const [arrEndDate, setArrEndDate] = useState('');
  const [arrBackdated, setArrBackdated] = useState(false);
  const [arrReason, setArrReason] = useState('');

  // Payment / Prepayment form
  const [payUserId, setPayUserId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('MPESA');
  const [payRef, setPayRef] = useState('');
  const [payDate, setPayDate] = useState('');
  const [payNotes, setPayNotes] = useState('');

  // Redemption & Transfer forms
  const [redeemSharesCount, setRedeemSharesCount] = useState('');
  const [redeemMethod, setRedeemMethod] = useState('BANK_TRANSFER');
  const [redeemReason, setRedeemReason] = useState('');
  const [transferToUserId, setTransferToUserId] = useState('');
  const [transferSharesCount, setTransferSharesCount] = useState('');
  const [transferReason, setTransferReason] = useState('');

  // Investment Income/Expense form
  const [incKind, setIncKind] = useState<'INCOME' | 'EXPENSE'>('INCOME');
  const [incAmount, setIncAmount] = useState('');
  const [incDesc, setIncDesc] = useState('');
  const [incMethod, setIncMethod] = useState('BANK_TRANSFER');

  // Distribution / Settlement form
  const [distPeriodId, setDistPeriodId] = useState('');
  const [distMethod, setDistMethod] = useState('');
  const [distIncome, setDistIncome] = useState('');
  const [distExpenses, setDistExpenses] = useState('0.00');
  const [distReserves, setDistReserves] = useState('0.00');
  const [distAmount, setDistAmount] = useState('');

  // Idempotency keys & busy states
  const [buyIdempotencyKey, setBuyIdempotencyKey] = useState(() => createIdempotencyKey());
  const [payIdempotencyKey, setPayIdempotencyKey] = useState(() => createIdempotencyKey());
  const [redeemIdempotencyKey, setRedeemIdempotencyKey] = useState(() => createIdempotencyKey());
  const [savingConfig, setSavingConfig] = useState(false);
  const [buying, setBuying] = useState(false);
  const [redeeming, setRedeeming] = useState(false);
  const [creatingDist, setCreatingDist] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const isAccountActive = accountStatus === 'ACTIVE';
  const canConfigure = permissions.includes('MANAGE_ACCOUNT_SETTINGS');
  const canManageShares = permissions.includes('MANAGE_SHARES');
  const canApprove = permissions.includes('APPROVE_EXPENSE');
  const canExport = permissions.includes('EXPORT_REPORTS');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sumData, txList, distList, periodList, arrList, obList, payList, penList, memberList] =
        await Promise.all([
          sharesApi.getSummary(accountId),
          sharesApi.listTransactions(accountId),
          sharesApi.listDistributions(accountId),
          sharesApi.listPeriods ? sharesApi.listPeriods(accountId).catch(() => []) : Promise.resolve([]),
          sharesApi.listArrangements ? sharesApi.listArrangements(accountId).catch(() => []) : Promise.resolve([]),
          sharesApi.listObligations ? sharesApi.listObligations(accountId).catch(() => []) : Promise.resolve([]),
          sharesApi.listPayments ? sharesApi.listPayments(accountId).catch(() => []) : Promise.resolve([]),
          sharesApi.listPenalties ? sharesApi.listPenalties(accountId).catch(() => []) : Promise.resolve([]),
          accountsApi.listMembers ? accountsApi.listMembers(accountId).catch(() => []) : Promise.resolve([]),
        ]);

      setSummary(sumData);
      setTransactions(txList);
      setDistributions(distList);
      setPeriods(periodList);
      setArrangements(arrList);
      setObligations(obList);
      setPayments(payList);
      setPenalties(penList);
      setMembers(memberList);

      if (sumData.configuration) {
        const c = sumData.configuration;
        setShareValue(c.shareValue);
        setMinShares(String(c.minShares));
        setAllowRedemption(c.allowRedemption);
        setAllowTransfer(c.allowTransfer);
        setAllowMemberSelfPurchase(Boolean(c.allowMemberSelfPurchase));
        setAllowMemberPaymentSubmission(Boolean(c.allowMemberPaymentSubmission));
        if (c.investmentPeriodDuration) setInvestmentPeriodDuration(c.investmentPeriodDuration);
        if (c.contributionAmount) setContributionAmount(c.contributionAmount);
        if (c.contributionFrequency) setContributionFrequency(c.contributionFrequency);
        if (c.contributionDueDay) setContributionDueDay(String(c.contributionDueDay));
        if (c.contributionGraceDays !== undefined) setContributionGraceDays(String(c.contributionGraceDays));
        setPenaltiesEnabled(Boolean(c.penaltiesEnabled));
        if (c.penaltyType) setPenaltyType(c.penaltyType);
        if (c.penaltyAmount) setPenaltyAmount(c.penaltyAmount);
        if (c.distributionMethod) setDistributionMethod(c.distributionMethod);
        if (c.liquidityReservePercent) setLiquidityReservePercent(c.liquidityReservePercent);
        if (c.maxLendingPercent) setMaxLendingPercent(c.maxLendingPercent);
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
        allowMemberSelfPurchase,
        allowMemberPaymentSubmission,
        investmentPeriodDuration,
        contributionAmount: contributionAmount.trim() || null,
        contributionFrequency,
        contributionDueDay: Number(contributionDueDay) || 1,
        contributionGraceDays: Number(contributionGraceDays) || 5,
        penaltiesEnabled,
        penaltyType,
        penaltyAmount: penaltyAmount.trim() || '0.00',
        distributionMethod,
        liquidityReservePercent: liquidityReservePercent.trim() || '10.00',
        maxLendingPercent: maxLendingPercent.trim() || '80.00',
      });
      await loadData();
      setFeedback('Share & investment rules configuration saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save share configuration.');
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleCreatePeriod(event: FormEvent) {
    event.preventDefault();
    if (busyAction || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setBusyAction('period');
    try {
      await sharesApi.createPeriod(accountId, {
        name: periodName.trim(),
        durationType: investmentPeriodDuration,
        startDate: new Date(periodStart).toISOString(),
        endDate: periodEnd ? new Date(periodEnd).toISOString() : undefined,
        distributionMethod,
      });
      setPeriodName('');
      setPeriodStart('');
      setPeriodEnd('');
      await loadData();
      setFeedback('Investment period created.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create investment period.');
    } finally {
      setBusyAction(null);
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
        userId: buyUserId || undefined,
        shares: buyShares.trim(),
        paymentMethod: buyMethod,
        paymentReference: buyRef.trim() || undefined,
        transactionDate: buyDate ? new Date(buyDate).toISOString() : undefined,
        notes: buyNotes.trim() || undefined,
        idempotencyKey: buyIdempotencyKey,
      });
      setBuyShares('');
      setBuyRef('');
      setBuyNotes('');
      setBuyIdempotencyKey(createIdempotencyKey());
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback(
        canManageShares
          ? 'Share purchase recorded and posted to ledger.'
          : 'Share purchase submitted for official verification.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to purchase shares.');
    } finally {
      setBuying(false);
    }
  }

  async function handleReviewShareTx(shareTxId: string, decision: 'APPROVED' | 'REJECTED') {
    if (busyAction || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setBusyAction(shareTxId);
    try {
      await sharesApi.reviewTransaction(accountId, shareTxId, {
        decision,
        idempotencyKey: createIdempotencyKey(),
      });
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback(`Share transaction ${decision.toLowerCase()}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to review share transaction.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveArrangement(event: FormEvent) {
    event.preventDefault();
    if (busyAction || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setBusyAction('arrangement');
    try {
      await sharesApi.upsertArrangement(accountId, {
        userId: arrUserId,
        investmentPeriodId: summary?.activePeriod?.id || undefined,
        expectedAmount: arrAmount.trim(),
        frequency: arrFreq,
        dueDay: Number(arrDueDay) || 1,
        effectiveStartDate: new Date(arrStartDate).toISOString(),
        endDate: arrEndDate ? new Date(arrEndDate).toISOString() : undefined,
        isBackdated: arrBackdated,
        backdateReason: arrBackdated ? arrReason.trim() : undefined,
        changeReason: !arrBackdated ? arrReason.trim() || undefined : undefined,
      });
      setArrReason('');
      await loadData();
      setFeedback('Member periodic contribution arrangement saved and obligations generated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save contribution arrangement.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRecordPayment(event: FormEvent) {
    event.preventDefault();
    if (busyAction || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setBusyAction('payment');
    try {
      await sharesApi.recordPayment(accountId, {
        userId: payUserId || undefined,
        amount: payAmount.trim(),
        paymentMethod: payMethod,
        paymentReference: payRef.trim() || undefined,
        actualPaymentDate: payDate ? new Date(payDate).toISOString() : undefined,
        notes: payNotes.trim() || undefined,
        idempotencyKey: payIdempotencyKey,
      });
      setPayAmount('');
      setPayRef('');
      setPayNotes('');
      setPayIdempotencyKey(createIdempotencyKey());
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback('Contribution payment recorded and allocated chronologically.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record payment.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleVerifyPayment(paymentId: string, decision: 'VERIFIED' | 'DISPUTED') {
    if (busyAction || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setBusyAction(paymentId);
    try {
      await sharesApi.verifyPayment(accountId, paymentId, { decision });
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback(`Payment ${decision.toLowerCase()}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to verify payment.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAssessPenalties() {
    if (busyAction || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setBusyAction('penalties');
    try {
      const res = await sharesApi.assessPenalties(accountId);
      await loadData();
      setFeedback(`Penalty check complete: ${res.assessedCount} new penalty/penalties assessed.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to assess penalties.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleWaivePenalty(penaltyId: string) {
    const reason = window.prompt('Enter waiver reason:');
    if (!reason || !reason.trim()) return;
    setBusyAction(penaltyId);
    setError(null);
    try {
      await sharesApi.waivePenalty(accountId, penaltyId, reason.trim());
      await loadData();
      setFeedback('Penalty waived.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to waive penalty.');
    } finally {
      setBusyAction(null);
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
      setFeedback('Share redemption recorded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to redeem shares.');
    } finally {
      setRedeeming(false);
    }
  }

  async function handleTransfer(event: FormEvent) {
    event.preventDefault();
    if (busyAction || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setBusyAction('transfer');
    try {
      await sharesApi.transfer(accountId, {
        toUserId: transferToUserId,
        shares: transferSharesCount.trim(),
        reason: transferReason.trim(),
      });
      setTransferSharesCount('');
      setTransferReason('');
      await loadData();
      setFeedback('Share transfer processed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to transfer shares.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRecordIncome(event: FormEvent) {
    event.preventDefault();
    if (busyAction || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setBusyAction('income');
    try {
      await sharesApi.recordIncomeOrExpense(accountId, {
        kind: incKind,
        amount: incAmount.trim(),
        description: incDesc.trim(),
        paymentMethod: incMethod,
        idempotencyKey: createIdempotencyKey(),
      });
      setIncAmount('');
      setIncDesc('');
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback(`Investment ${incKind.toLowerCase()} posted to ledger.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record investment income/expense.');
    } finally {
      setBusyAction(null);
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
        investmentPeriodId: distPeriodId || undefined,
        allocationMethod: distMethod || undefined,
        totalIncome: distIncome.trim() || undefined,
        totalExpenses: distExpenses.trim() || undefined,
        requiredReserves: distReserves.trim() || undefined,
        distributedAmount: distAmount.trim() || undefined,
      });
      setDistIncome('');
      setDistAmount('');
      await loadData();
      setFeedback('Surplus distribution & loan offsets calculated and queued for approval.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create distribution.');
    } finally {
      setCreatingDist(false);
    }
  }

  async function handleApproveDistribution(distributionId: string, approveOnly = false) {
    if (busyAction || !isAccountActive) return;
    setError(null);
    setFeedback(null);
    setBusyAction(distributionId);
    try {
      await sharesApi.approveDistribution(accountId, distributionId, {
        paymentMethod: 'BANK_TRANSFER',
        approveOnly,
        idempotencyKey: createIdempotencyKey(),
      });
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback(
        approveOnly
          ? 'Settlement approved and loan offsets applied. Individual payouts can now be recorded.'
          : 'Distribution approved and posted to ledger.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to approve distribution.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePayAllocation(distributionId: string, allocationId: string) {
    if (busyAction || !isAccountActive) return;
    setError(null);
    setBusyAction(allocationId);
    try {
      await sharesApi.paySettlementAllocation(accountId, distributionId, allocationId, {
        paymentMethod: 'BANK_TRANSFER',
        idempotencyKey: createIdempotencyKey(),
      });
      await Promise.all([loadData(), onLedgerUpdated()]);
      setFeedback('Member settlement payout recorded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record settlement payout.');
    } finally {
      setBusyAction(null);
    }
  }

  if (loading) {
    return <p className="status-banner status-loading">Loading share-based savings…</p>;
  }

  const canSubmitPurchase =
    isAccountActive && (canManageShares || Boolean(summary?.configuration?.allowMemberSelfPurchase));
  const canSubmitPayment =
    isAccountActive &&
    (canManageShares || Boolean(summary?.configuration?.allowMemberPaymentSubmission));
  const pendingShareTxs = transactions.filter((t) => t.status === 'PENDING_VERIFICATION');
  const approvedRedemptions = transactions.filter(
    (t) => t.type === 'REDEMPTION' && t.status === 'APPROVED',
  );
  const pendingPayments = payments.filter((p) => p.verificationStatus === 'PENDING_VERIFICATION');

  return (
    <section className="card">
      <div className="card-header">
        <div>
          <h2 className="card-title">Share-Based Savings &amp; Group Investment Pool</h2>
          <p className="card-subtitle">
            Shares represent ownership interests; periodic contributions fulfil commitments without
            creating extra shares.
          </p>
        </div>
        {canExport && (
          <a
            href={sharesApi.exportRegisterCsvUrl(accountId)}
            target="_blank"
            rel="noreferrer"
            className="btn btn-secondary btn-sm"
          >
            Export Register (CSV)
          </a>
        )}
      </div>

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
            <dt>Periodic Capital Contributed</dt>
            <dd>
              {currency} {summary.totalCapitalContributed ?? '0.00'}
            </dd>
          </div>
          <div className="metric">
            <dt>My Shares</dt>
            <dd>
              {summary.myShares} ({currency} {summary.myShareValue})
            </dd>
          </div>
          {summary.poolPosition && (
            <>
              <div className="metric">
                <dt>Pool Cash Available</dt>
                <dd>
                  {currency} {summary.poolPosition.cashAvailable}
                </dd>
              </div>
              <div className="metric">
                <dt>Loans Principal Outstanding</dt>
                <dd>
                  {currency} {summary.poolPosition.outstandingLoanPrincipal}
                </dd>
              </div>
              <div className="metric">
                <dt>Available for Lending</dt>
                <dd>
                  {currency} {summary.poolPosition.availableForNewLoans}
                </dd>
              </div>
            </>
          )}
        </dl>
      )}

      {/* 1. Share Rules & Investment Period Configuration */}
      {canConfigure && (
        <details className="subcard" style={{ marginTop: '1rem' }} open>
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
            1. Share Rules, Contribution &amp; Investment Period Configuration
          </summary>
          <form className="form-stack" onSubmit={handleSaveConfig} style={{ marginTop: '0.75rem' }}>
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
              <div className="field">
                <label htmlFor="sh-period-dur">Investment Period Duration</label>
                <select
                  id="sh-period-dur"
                  value={investmentPeriodDuration}
                  onChange={(e) => setInvestmentPeriodDuration(e.target.value)}
                >
                  <option value="WEEKLY">Weekly</option>
                  <option value="MONTHLY">Monthly</option>
                  <option value="QUARTERLY">Quarterly</option>
                  <option value="HALF_YEARLY">Half-yearly</option>
                  <option value="ANNUALLY">Annually</option>
                  <option value="CUSTOM">Custom</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="sh-cont-amt">Default Periodic Contribution ({currency})</label>
                <input
                  id="sh-cont-amt"
                  type="text"
                  value={contributionAmount}
                  onChange={(e) => setContributionAmount(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="sh-cont-freq">Contribution Frequency</label>
                <select
                  id="sh-cont-freq"
                  value={contributionFrequency}
                  onChange={(e) => setContributionFrequency(e.target.value)}
                >
                  <option value="WEEKLY">Weekly</option>
                  <option value="FORTNIGHTLY">Fortnightly</option>
                  <option value="MONTHLY">Monthly</option>
                  <option value="QUARTERLY">Quarterly</option>
                  <option value="HALF_YEARLY">Half-yearly</option>
                  <option value="ANNUALLY">Annually</option>
                  <option value="CUSTOM">Custom</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="sh-due-day">Due Day / Grace Days</label>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <input
                    id="sh-due-day"
                    type="number"
                    min={1}
                    max={31}
                    value={contributionDueDay}
                    onChange={(e) => setContributionDueDay(e.target.value)}
                    title="Due day of month"
                  />
                  <input
                    type="number"
                    min={0}
                    max={90}
                    value={contributionGraceDays}
                    onChange={(e) => setContributionGraceDays(e.target.value)}
                    title="Grace period (days)"
                  />
                </div>
              </div>
              <div className="field">
                <label htmlFor="sh-dist-method">Default Distribution Method</label>
                <select
                  id="sh-dist-method"
                  value={distributionMethod}
                  onChange={(e) => setDistributionMethod(e.target.value)}
                >
                  <option value="TIME_WEIGHTED_SHARES">Time-Weighted Shareholding (Default)</option>
                  <option value="PROPORTIONAL_SHARES">Proportional to Shares Held</option>
                  <option value="EQUAL">Equal Distribution</option>
                  <option value="CUSTOM">Custom Allocation</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="sh-pen-amt">Penalty ({penaltyType})</label>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <select
                    value={penaltyType}
                    onChange={(e) => setPenaltyType(e.target.value as 'FIXED' | 'PERCENTAGE')}
                  >
                    <option value="FIXED">Fixed</option>
                    <option value="PERCENTAGE">%</option>
                  </select>
                  <input
                    id="sh-pen-amt"
                    type="text"
                    value={penaltyAmount}
                    onChange={(e) => setPenaltyAmount(e.target.value)}
                  />
                </div>
              </div>
              <div className="field">
                <label htmlFor="sh-liq-res">Liquidity Reserve % / Max Lending %</label>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <input
                    id="sh-liq-res"
                    type="text"
                    value={liquidityReservePercent}
                    onChange={(e) => setLiquidityReservePercent(e.target.value)}
                    title="Minimum Liquidity Reserve %"
                  />
                  <input
                    type="text"
                    value={maxLendingPercent}
                    onChange={(e) => setMaxLendingPercent(e.target.value)}
                    title="Max Lending %"
                  />
                </div>
              </div>
              <div className="field" style={{ justifyContent: 'center' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <input
                    type="checkbox"
                    checked={allowMemberSelfPurchase}
                    onChange={(e) => setAllowMemberSelfPurchase(e.target.checked)}
                  />
                  <span>Allow members to record their own share purchases</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <input
                    type="checkbox"
                    checked={allowMemberPaymentSubmission}
                    onChange={(e) => setAllowMemberPaymentSubmission(e.target.checked)}
                  />
                  <span>Allow members to submit contribution payments</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <input
                    type="checkbox"
                    checked={penaltiesEnabled}
                    onChange={(e) => setPenaltiesEnabled(e.target.checked)}
                  />
                  <span>Enable Overdue Penalties</span>
                </label>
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

          {isAccountActive && (
            <form className="form-stack" onSubmit={handleCreatePeriod} style={{ marginTop: '1rem' }}>
              <h4 className="card-title">Create Investment Period</h4>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="ip-name">Period Name</label>
                  <input
                    id="ip-name"
                    type="text"
                    value={periodName}
                    onChange={(e) => setPeriodName(e.target.value)}
                    placeholder="e.g. 2026 Investment Cycle"
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="ip-start">Start Date</label>
                  <input
                    id="ip-start"
                    type="date"
                    value={periodStart}
                    onChange={(e) => setPeriodStart(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="ip-end">End Date (Optional)</label>
                  <input
                    id="ip-end"
                    type="date"
                    value={periodEnd}
                    onChange={(e) => setPeriodEnd(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <button type="submit" className="btn btn-secondary btn-sm" disabled={busyAction !== null}>
                  Create Investment Period
                </button>
              </div>
            </form>
          )}
          {periods.length > 0 && (
            <ul style={{ marginTop: '0.75rem', fontSize: '0.9rem' }}>
              {periods.map((p) => (
                <li key={p.id}>
                  <strong>{p.name}</strong> ({p.durationType}) —{' '}
                  {new Date(p.startDate).toLocaleDateString()} to{' '}
                  {new Date(p.endDate).toLocaleDateString()} [{p.status}]
                </li>
              ))}
            </ul>
          )}
        </details>
      )}

      {/* 2. Record Share Purchase & Pending Verifications */}
      {canSubmitPurchase && (
        <div className="form-grid" style={{ marginTop: '1rem' }}>
          <form className="form-stack subcard" onSubmit={handlePurchase}>
            <h3 className="card-title">Record Share Purchase</h3>
            {canManageShares && members.length > 0 && (
              <div className="field">
                <label htmlFor="sh-buy-user">Purchasing Member (blank = self)</label>
                <select
                  id="sh-buy-user"
                  value={buyUserId}
                  onChange={(e) => setBuyUserId(e.target.value)}
                >
                  <option value="">Self</option>
                  {members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.user.fullName}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="field">
              <label htmlFor="sh-buy-cnt">Shares to Purchase</label>
              <input
                id="sh-buy-cnt"
                type="text"
                value={buyShares}
                onChange={(e) => setBuyShares(e.target.value)}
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
                <option value="OTHER">Other</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="sh-buy-ref">Payment Reference</label>
              <input
                id="sh-buy-ref"
                type="text"
                value={buyRef}
                onChange={(e) => setBuyRef(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="sh-buy-date">Purchase Date (Optional)</label>
              <input
                id="sh-buy-date"
                type="date"
                value={buyDate}
                onChange={(e) => setBuyDate(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="sh-buy-notes">Notes</label>
              <input
                id="sh-buy-notes"
                type="text"
                value={buyNotes}
                onChange={(e) => setBuyNotes(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-sm" disabled={buying || !isAccountActive}>
              {buying ? 'Recording…' : canManageShares ? 'Purchase Shares' : 'Submit Share Purchase'}
            </button>
          </form>

          {canManageShares && (
            <form className="form-stack subcard" onSubmit={handleRedeem}>
              <h3 className="card-title">Redeem Shares</h3>
              <div className="field">
                <label htmlFor="sh-red-cnt">Shares to Redeem</label>
                <input
                  id="sh-red-cnt"
                  type="text"
                  value={redeemSharesCount}
                  onChange={(e) => setRedeemSharesCount(e.target.value)}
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
                  required
                />
              </div>
              <button
                type="submit"
                className="btn btn-secondary btn-sm"
                disabled={redeeming || !isAccountActive}
              >
                {redeeming ? 'Redeeming…' : 'Redeem Shares'}
              </button>
            </form>
          )}
        </div>
      )}

      {canManageShares && pendingShareTxs.length > 0 && (
        <div className="subcard" style={{ marginTop: '1rem' }}>
          <h3 className="card-title">Pending Share Verifications ({pendingShareTxs.length})</h3>
          {pendingShareTxs.map((tx) => (
            <div
              key={tx.id}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '0.5rem 0',
                borderBottom: '1px solid #e2e8f0',
              }}
            >
              <span>
                {tx.user.fullName} — {tx.type} {tx.shares} shares ({currency} {tx.totalAmount})
              </span>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => handleReviewShareTx(tx.id, 'APPROVED')}
                  disabled={busyAction !== null}
                >
                  Verify &amp; Approve
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => handleReviewShareTx(tx.id, 'REJECTED')}
                  disabled={busyAction !== null}
                >
                  Reject
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 3. Periodic Contribution Arrangements, Obligations & Payments */}
      <details className="subcard" style={{ marginTop: '1rem' }}>
        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
          2. Periodic Contribution Obligations, Payments &amp; Prepayments ({arrangements.length}{' '}
          arrangements, {obligations.length} obligations)
        </summary>

        {canManageShares && isAccountActive && (
          <form className="form-stack" onSubmit={handleSaveArrangement} style={{ marginTop: '0.75rem' }}>
            <h4 className="card-title">Assign / Change Member Periodic Obligation</h4>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="arr-user">Member</label>
                <select
                  id="arr-user"
                  value={arrUserId}
                  onChange={(e) => setArrUserId(e.target.value)}
                  required
                >
                  <option value="">Select member…</option>
                  {members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.user.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="arr-amt">Expected Amount ({currency})</label>
                <input
                  id="arr-amt"
                  type="text"
                  value={arrAmount}
                  onChange={(e) => setArrAmount(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="arr-freq">Frequency</label>
                <select
                  id="arr-freq"
                  value={arrFreq}
                  onChange={(e) => setArrFreq(e.target.value)}
                >
                  <option value="WEEKLY">Weekly</option>
                  <option value="FORTNIGHTLY">Fortnightly</option>
                  <option value="MONTHLY">Monthly</option>
                  <option value="QUARTERLY">Quarterly</option>
                  <option value="HALF_YEARLY">Half-yearly</option>
                  <option value="ANNUALLY">Annually</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="arr-due">Due Day</label>
                <input
                  id="arr-due"
                  type="number"
                  min={1}
                  max={31}
                  value={arrDueDay}
                  onChange={(e) => setArrDueDay(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="arr-start">Effective Start Date</label>
                <input
                  id="arr-start"
                  type="date"
                  value={arrStartDate}
                  onChange={(e) => setArrStartDate(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="arr-end">End Date (Optional)</label>
                <input
                  id="arr-end"
                  type="date"
                  value={arrEndDate}
                  onChange={(e) => setArrEndDate(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="arr-reason">Change / Backdate Reason</label>
                <input
                  id="arr-reason"
                  type="text"
                  value={arrReason}
                  onChange={(e) => setArrReason(e.target.value)}
                  placeholder="Required if backdated or changing"
                />
              </div>
              <div className="field" style={{ justifyContent: 'center' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <input
                    type="checkbox"
                    checked={arrBackdated}
                    onChange={(e) => setArrBackdated(e.target.checked)}
                  />
                  <span>Authorised Backdated Commitment</span>
                </label>
              </div>
            </div>
            <div>
              <button type="submit" className="btn btn-sm" disabled={busyAction !== null}>
                Save Arrangement &amp; Generate Obligations
              </button>
            </div>
          </form>
        )}

        {canSubmitPayment && (
          <form className="form-stack" onSubmit={handleRecordPayment} style={{ marginTop: '1rem' }}>
            <h4 className="card-title">Record Contribution Payment / Prepayment</h4>
            <div className="form-grid">
              {canManageShares && members.length > 0 && (
                <div className="field">
                  <label htmlFor="pay-user">Member (blank = self)</label>
                  <select
                    id="pay-user"
                    value={payUserId}
                    onChange={(e) => setPayUserId(e.target.value)}
                  >
                    <option value="">Self</option>
                    {members.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.user.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="field">
                <label htmlFor="pay-amt">Amount ({currency})</label>
                <input
                  id="pay-amt"
                  type="text"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="pay-method">Payment Method</label>
                <select
                  id="pay-method"
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                >
                  <option value="MPESA">M-Pesa</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="CASH">Cash</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="pay-ref">Reference</label>
                <input
                  id="pay-ref"
                  type="text"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="pay-date">Actual Payment Date</label>
                <input
                  id="pay-date"
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="pay-notes">Notes</label>
                <input
                  id="pay-notes"
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                />
              </div>
            </div>
            <div>
              <button type="submit" className="btn btn-sm" disabled={busyAction !== null}>
                Record Payment
              </button>
            </div>
          </form>
        )}

        {canManageShares && pendingPayments.length > 0 && (
          <div style={{ marginTop: '1rem' }}>
            <h4 className="card-title">Pending Payment Verifications ({pendingPayments.length})</h4>
            {pendingPayments.map((p) => (
              <div
                key={p.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: '0.4rem 0',
                  borderBottom: '1px solid #e2e8f0',
                }}
              >
                <span>
                  {p.user?.fullName ?? p.userId}: {currency} {p.amount} ({p.paymentMethod})
                </span>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handleVerifyPayment(p.id, 'VERIFIED')}
                    disabled={busyAction !== null}
                  >
                    Verify
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleVerifyPayment(p.id, 'DISPUTED')}
                    disabled={busyAction !== null}
                  >
                    Dispute
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {obligations.length > 0 && (
          <div className="table-wrap" style={{ marginTop: '1rem' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Period</th>
                  <th>Due Date</th>
                  <th>Expected</th>
                  <th>Paid</th>
                  <th>Penalty</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {obligations.slice(0, 30).map((ob) => (
                  <tr key={ob.id}>
                    <td>{ob.user?.fullName ?? ob.userId}</td>
                    <td>{ob.periodLabel}</td>
                    <td>{new Date(ob.dueDate).toLocaleDateString()}</td>
                    <td>
                      {currency} {ob.expectedAmount}
                    </td>
                    <td>
                      {currency} {ob.paidAmount}
                    </td>
                    <td>
                      {currency} {ob.penaltyAssessed}
                    </td>
                    <td>
                      <span className="badge">{ob.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </details>

      {/* 4. Penalties & Waivers */}
      <details className="subcard" style={{ marginTop: '1rem' }}>
        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
          3. Penalties &amp; Waivers ({penalties.length})
        </summary>
        {canManageShares && isAccountActive && (
          <div style={{ marginTop: '0.75rem' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleAssessPenalties}
              disabled={busyAction !== null}
            >
              Assess Overdue Penalties
            </button>
          </div>
        )}
        {penalties.length > 0 && (
          <div className="table-wrap" style={{ marginTop: '0.75rem' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Period</th>
                  <th>Assessed</th>
                  <th>Collected</th>
                  <th>Waived</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {penalties.map((pen) => (
                  <tr key={pen.id}>
                    <td>{pen.user?.fullName ?? pen.userId}</td>
                    <td>{pen.obligation?.periodLabel ?? pen.obligationId}</td>
                    <td>
                      {currency} {pen.amount}
                    </td>
                    <td>
                      {currency} {pen.collectedAmount}
                    </td>
                    <td>
                      {currency} {pen.waivedAmount}
                    </td>
                    <td>
                      <span className="badge">{pen.status}</span>
                    </td>
                    <td>
                      {canManageShares &&
                        pen.status !== 'WAIVED' &&
                        pen.status !== 'COLLECTED' && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleWaivePenalty(pen.id)}
                            disabled={busyAction !== null}
                          >
                            Waive
                          </button>
                        )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </details>

      {/* 5. Member Shareholdings Register */}
      {summary && summary.shareholdings.length > 0 && (
        <div style={{ marginTop: '1rem' }}>
          <h3 className="card-title">Member Shareholdings Register</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Shares</th>
                  <th>Share Value</th>
                  <th>Capital Contributed</th>
                  <th>Obligations</th>
                  <th>Paid</th>
                  <th>Arrears</th>
                  <th>Paid in Advance</th>
                  <th>Linked Loan</th>
                  <th>Status</th>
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
                    <td>
                      {currency} {sh.capitalContributed ?? '0.00'}
                    </td>
                    <td>
                      {currency} {sh.obligationsSummary?.totalObligations ?? '0.00'}
                    </td>
                    <td>
                      {currency} {sh.obligationsSummary?.amountPaid ?? '0.00'}
                    </td>
                    <td>
                      {currency} {sh.obligationsSummary?.arrears ?? '0.00'}
                    </td>
                    <td>
                      {currency} {sh.obligationsSummary?.amountPaidInAdvance ?? '0.00'}
                    </td>
                    <td>
                      {currency} {sh.obligationsSummary?.linkedLoanBalance ?? '0.00'}
                    </td>
                    <td>
                      <span className="badge">{sh.membershipStatus ?? 'ACTIVE'}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 6. Transfers & Approved Redemption Payouts */}
      {summary?.configuration?.allowTransfer && isAccountActive && (
        <details className="subcard" style={{ marginTop: '1rem' }}>
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>4. Share Transfers</summary>
          <form className="form-stack" onSubmit={handleTransfer} style={{ marginTop: '0.75rem' }}>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="tr-to">Recipient Member</label>
                <select
                  id="tr-to"
                  value={transferToUserId}
                  onChange={(e) => setTransferToUserId(e.target.value)}
                  required
                >
                  <option value="">Select recipient…</option>
                  {members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.user.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="tr-shares">Shares to Transfer</label>
                <input
                  id="tr-shares"
                  type="text"
                  value={transferSharesCount}
                  onChange={(e) => setTransferSharesCount(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="tr-reason">Reason</label>
                <input
                  id="tr-reason"
                  type="text"
                  value={transferReason}
                  onChange={(e) => setTransferReason(e.target.value)}
                  required
                />
              </div>
            </div>
            <div>
              <button type="submit" className="btn btn-sm" disabled={busyAction !== null}>
                Transfer Shares
              </button>
            </div>
          </form>
        </details>
      )}

      {canManageShares && approvedRedemptions.length > 0 && (
        <div className="subcard" style={{ marginTop: '1rem' }}>
          <h4 className="card-title">Approved Redemptions Awaiting Payout</h4>
          {approvedRedemptions.map((r) => (
            <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.4rem 0' }}>
              <span>
                {r.user.fullName} — {r.shares} shares ({currency} {r.totalAmount})
              </span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  sharesApi
                    .completeRedemption(accountId, r.id, {
                      paymentMethod: 'BANK_TRANSFER',
                      idempotencyKey: createIdempotencyKey(),
                    })
                    .then(() => Promise.all([loadData(), onLedgerUpdated()]))
                }
              >
                Record Payout
              </button>
            </div>
          ))}
        </div>
      )}

      {/* 7. Investment Income & Expenses */}
      {canManageShares && isAccountActive && (
        <details className="subcard" style={{ marginTop: '1rem' }}>
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
            5. Other Investment Income &amp; Expenses
          </summary>
          <form className="form-stack" onSubmit={handleRecordIncome} style={{ marginTop: '0.75rem' }}>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="inc-kind">Type</label>
                <select
                  id="inc-kind"
                  value={incKind}
                  onChange={(e) => setIncKind(e.target.value as 'INCOME' | 'EXPENSE')}
                >
                  <option value="INCOME">Investment Income</option>
                  <option value="EXPENSE">Investment Expense</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="inc-amt">Amount ({currency})</label>
                <input
                  id="inc-amt"
                  type="text"
                  value={incAmount}
                  onChange={(e) => setIncAmount(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="inc-desc">Description</label>
                <input
                  id="inc-desc"
                  type="text"
                  value={incDesc}
                  onChange={(e) => setIncDesc(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="inc-method">Payment Method</label>
                <select
                  id="inc-method"
                  value={incMethod}
                  onChange={(e) => setIncMethod(e.target.value)}
                >
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="MPESA">M-Pesa</option>
                  <option value="CASH">Cash</option>
                </select>
              </div>
            </div>
            <div>
              <button type="submit" className="btn btn-sm" disabled={busyAction !== null}>
                Post to Pool Ledger
              </button>
            </div>
          </form>
        </details>
      )}

      {/* 8. Surplus Distribution Proposal & End-of-Period Settlement */}
      {canManageShares && isAccountActive && (
        <form className="form-stack subcard" onSubmit={handleCreateDistribution} style={{ marginTop: '1rem' }}>
          <h3 className="card-title">Propose Surplus Distribution &amp; End-of-Period Settlement</h3>
          <p className="card-subtitle">
            Leave income/expenses blank to auto-derive authoritative figures from the double-entry
            ledger. Outstanding loans funded from this pool are automatically offset.
          </p>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="dist-period">Investment Period (Optional)</label>
              <select
                id="dist-period"
                value={distPeriodId}
                onChange={(e) => setDistPeriodId(e.target.value)}
              >
                <option value="">Current / Ad-hoc</option>
                {periods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="dist-method">Distribution Method</label>
              <select
                id="dist-method"
                value={distMethod}
                onChange={(e) => setDistMethod(e.target.value)}
              >
                <option value="">Account Default ({distributionMethod})</option>
                <option value="TIME_WEIGHTED_SHARES">Time-Weighted Shareholding</option>
                <option value="PROPORTIONAL_SHARES">Proportional to Shares</option>
                <option value="EQUAL">Equal</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="dist-inc">Total Income ({currency}, blank = ledger)</label>
              <input
                id="dist-inc"
                type="text"
                value={distIncome}
                onChange={(e) => setDistIncome(e.target.value)}
                placeholder="Auto from ledger"
              />
            </div>
            <div className="field">
              <label htmlFor="dist-exp">Total Expenses ({currency})</label>
              <input
                id="dist-exp"
                type="text"
                value={distExpenses}
                onChange={(e) => setDistExpenses(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="dist-res">Required Reserves ({currency})</label>
              <input
                id="dist-res"
                type="text"
                value={distReserves}
                onChange={(e) => setDistReserves(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="dist-amt">Amount to Distribute ({currency})</label>
              <input
                id="dist-amt"
                type="text"
                value={distAmount}
                onChange={(e) => setDistAmount(e.target.value)}
                placeholder="Auto = distributable surplus"
              />
            </div>
          </div>
          <div>
            <button type="submit" className="btn btn-sm" disabled={creatingDist}>
              {creatingDist ? 'Calculating…' : 'Propose Surplus Distribution'}
            </button>
          </div>
        </form>
      )}

      {distributions.length > 0 && (
        <div style={{ marginTop: '1rem' }}>
          <h3 className="card-title">Surplus Distributions &amp; Settlement Statements</h3>
          {distributions.map((d) => (
            <div key={d.id} className="subcard" style={{ marginBottom: '0.75rem' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.5rem',
                }}
              >
                <span>
                  Surplus: <strong>{currency} {d.distributableSurplus}</strong> · Distributed:{' '}
                  <strong>{currency} {d.distributedAmount}</strong> · Loan Offsets:{' '}
                  <strong>{currency} {d.totalLoanOffsets ?? '0.00'}</strong> · Net Payable:{' '}
                  <strong>{currency} {d.netPayableAmount ?? d.distributedAmount}</strong> ({d.allocationMethod})
                </span>
                <span className="badge">{d.status}</span>
                {d.status === 'PENDING_APPROVAL' && canApprove && isAccountActive && (
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleApproveDistribution(d.id, true)}
                      disabled={busyAction !== null}
                    >
                      Approve &amp; Apply Offsets
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => handleApproveDistribution(d.id, false)}
                      disabled={busyAction !== null}
                    >
                      Approve &amp; Pay Out
                    </button>
                  </div>
                )}
              </div>
              {d.allocations.length > 0 && (
                <div className="table-wrap" style={{ marginTop: '0.5rem' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Member</th>
                        <th>Shares / Share-Months</th>
                        <th>Gross Entitlement</th>
                        <th>Loan Offset (P / I / Pen)</th>
                        <th>Net Payable</th>
                        <th>Settlement Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.allocations.map((a) => (
                        <tr key={a.id}>
                          <td>{a.user.fullName}</td>
                          <td>
                            {a.eligibleShares} ({a.shareMonths ?? a.eligibleShares} sm)
                          </td>
                          <td>
                            {currency} {a.grossEntitlement ?? a.amount}
                          </td>
                          <td>
                            {currency} {a.totalLoanOffset ?? '0.00'} (
                            {a.loanOffsetPrincipal ?? '0.00'} / {a.loanOffsetInterest ?? '0.00'} /{' '}
                            {a.loanOffsetPenalties ?? '0.00'})
                          </td>
                          <td>
                            {currency} {a.netPayable ?? a.amount}
                          </td>
                          <td>
                            <span className="badge">{a.paymentStatus ?? d.status}</span>
                          </td>
                          <td>
                            {d.status === 'APPROVED' &&
                              a.paymentStatus === 'PENDING' &&
                              canManageShares && (
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() => handlePayAllocation(d.id, a.id)}
                                  disabled={busyAction !== null}
                                >
                                  Record Payout
                                </button>
                              )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {transactions.length > 0 && (
        <div style={{ marginTop: '1rem' }}>
          <h3 className="card-title">Share Transaction History</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Member</th>
                  <th>Type</th>
                  <th>Shares</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Ledger Ref</th>
                </tr>
              </thead>
              <tbody>
                {transactions.map((tx) => (
                  <tr key={tx.id}>
                    <td>{new Date(tx.transactionDate ?? tx.createdAt).toLocaleDateString()}</td>
                    <td>{tx.user.fullName}</td>
                    <td>{tx.type}</td>
                    <td>{tx.shares}</td>
                    <td>
                      {currency} {tx.totalAmount}
                    </td>
                    <td>
                      <span className="badge">{tx.status ?? 'COMPLETED'}</span>
                    </td>
                    <td>{tx.transaction?.transactionNumber ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
