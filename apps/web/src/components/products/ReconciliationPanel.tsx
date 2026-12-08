import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { reconciliationApi } from '../../services/apiClient';
import type {
  AccountStatus,
  ExternalStatementItem,
  ReconciliationPolicy,
  ReconciliationSessionDetail,
  ReconciliationSessionItem,
  StatementUploadPreview,
} from '../../types/api';

interface ReconciliationPanelProps {
  accountId: string;
  currency: string;
  accountStatus?: AccountStatus;
  reconciliationPolicy?: ReconciliationPolicy;
  permissions: string[];
  onLedgerUpdated: () => Promise<void>;
}

export function ReconciliationPanel({
  accountId,
  currency,
  accountStatus = 'ACTIVE',
  reconciliationPolicy = 'EXTERNAL_RECONCILIATION_OPTIONAL',
  permissions,
  onLedgerUpdated,
}: ReconciliationPanelProps) {
  const [statements, setStatements] = useState<ExternalStatementItem[]>([]);
  const [sessions, setSessions] = useState<ReconciliationSessionItem[]>([]);
  const [activeSession, setActiveSession] = useState<ReconciliationSessionDetail | null>(null);
  const [preview, setPreview] = useState<StatementUploadPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Upload form
  const [sourceType, setSourceType] = useState<'MPESA' | 'BANK' | 'CASH' | 'OTHER'>('MPESA');
  const [openingBal, setOpeningBal] = useState('');
  const [closingBal, setClosingBal] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  // Session creation form
  const [sessionStatementId, setSessionStatementId] = useState('');
  const [periodStart, setPeriodStart] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().slice(0, 10);
  });
  const [periodEnd, setPeriodEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [sessionNotes, setSessionNotes] = useState('');

  // Manual match selection per unmatched external row
  const [manualTargets, setManualTargets] = useState<Record<string, string>>({});
  const [disputeTargetId, setDisputeTargetId] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState('');

  const isAccountActive = accountStatus === 'ACTIVE';
  const canReconcile = permissions.includes('RECONCILE_TRANSACTIONS');
  const canExport = permissions.includes('EXPORT_REPORTS');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [stmtList, sessList] = await Promise.all([
        reconciliationApi.listStatements(accountId),
        reconciliationApi.listSessions(accountId),
      ]);
      setStatements(stmtList);
      setSessions(sessList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load reconciliation data.');
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleOpenSession(sessionId: string) {
    setError(null);
    try {
      const detail = await reconciliationApi.getSessionDetail(accountId, sessionId);
      setActiveSession(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load reconciliation session.');
    }
  }

  async function handleUploadPreview(event: FormEvent) {
    event.preventDefault();
    if (!selectedFile) {
      setError('Select a CSV or XLSX statement file first.');
      return;
    }
    setError(null);
    setFeedback(null);
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('sourceType', sourceType);
      if (openingBal.trim()) formData.append('openingBalance', openingBal.trim());
      if (closingBal.trim()) formData.append('closingBalance', closingBal.trim());

      const res = await reconciliationApi.uploadStatement(accountId, formData);
      setPreview(res);
      await loadData();
      setFeedback(
        `Statement previewed: ${res.validRowCount} valid rows, ${res.errorCount} validation errors, ${res.duplicateCount} potential duplicates.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Statement upload failed.');
    }
  }

  async function handleConfirmImport(statementId: string) {
    setError(null);
    setFeedback(null);
    try {
      await reconciliationApi.confirmImport(accountId, statementId);
      setPreview(null);
      setSelectedFile(null);
      await loadData();
      setSessionStatementId(statementId);
      setFeedback('Statement imported successfully and ready for reconciliation.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to confirm statement import.');
    }
  }

  async function handleCreateSession(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const detail = await reconciliationApi.createSession(accountId, {
        statementId: sessionStatementId || undefined,
        periodStart: new Date(`${periodStart}T00:00:00.000Z`).toISOString(),
        periodEnd: new Date(`${periodEnd}T23:59:59.000Z`).toISOString(),
        notes: sessionNotes.trim() || undefined,
      });
      setActiveSession(detail);
      setSessionNotes('');
      await loadData();
      setFeedback(
        `Reconciliation session created: ${detail.summary.suggestedCount} suggested matches found.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create reconciliation session.');
    }
  }

  async function handleDecideMatch(
    matchId: string,
    decision: 'CONFIRMED' | 'REJECTED' | 'DISPUTED',
  ) {
    if (!activeSession) return;
    setError(null);
    setFeedback(null);
    try {
      await reconciliationApi.decideMatch(accountId, activeSession.session.id, matchId, {
        decision,
      });
      await Promise.all([handleOpenSession(activeSession.session.id), onLedgerUpdated()]);
      setFeedback(`Match marked as ${decision}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update match.');
    }
  }

  async function handleManualMatch(externalTransactionId: string) {
    if (!activeSession) return;
    const internalTransactionId = manualTargets[externalTransactionId];
    if (!internalTransactionId) {
      setError('Select an internal ledger transaction to match.');
      return;
    }
    setError(null);
    setFeedback(null);
    try {
      await reconciliationApi.manualMatch(accountId, activeSession.session.id, {
        externalTransactionId,
        internalTransactionId,
      });
      await Promise.all([handleOpenSession(activeSession.session.id), onLedgerUpdated()]);
      setFeedback('Manual match confirmed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create manual match.');
    }
  }

  async function handleDisputeExternal(externalTransactionId: string) {
    if (!activeSession) return;
    if (disputeTargetId !== externalTransactionId) {
      setDisputeTargetId(externalTransactionId);
      setDisputeReason('');
      return;
    }
    if (disputeReason.trim().length < 3) {
      setError('Enter an investigation reason of at least 3 characters.');
      return;
    }
    setError(null);
    setFeedback(null);
    try {
      await reconciliationApi.flagExternalDiscrepancy(
        accountId,
        activeSession.session.id,
        externalTransactionId,
        disputeReason.trim(),
      );
      setDisputeTargetId(null);
      setDisputeReason('');
      await handleOpenSession(activeSession.session.id);
      setFeedback('External entry flagged as DISPUTED for investigation.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to flag discrepancy.');
    }
  }

  async function handleDownloadStatement(statementId: string, fileName: string) {
    setError(null);
    try {
      const blob = await reconciliationApi.downloadStatement(accountId, statementId);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download statement file.');
    }
  }

  async function handleCompleteSession(
    status: 'RECONCILED' | 'PARTIALLY_RECONCILED' | 'DISCREPANCY_DETECTED',
  ) {
    if (!activeSession) return;
    setError(null);
    setFeedback(null);
    try {
      await reconciliationApi.completeSession(accountId, activeSession.session.id, { status });
      await Promise.all([handleOpenSession(activeSession.session.id), loadData()]);
      setFeedback(`Reconciliation session finalized as ${status}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to complete reconciliation.');
    }
  }

  async function handleExportCsv() {
    if (!activeSession) return;
    setError(null);
    try {
      const csv = await reconciliationApi.exportCsv(accountId, activeSession.session.id);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `reconciliation-${activeSession.session.id.slice(0, 8)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export reconciliation CSV.');
    }
  }

  if (loading) {
    return <p className="status-banner status-loading">Loading statement reconciliation…</p>;
  }

  return (
    <section className="card">
      <div className="card-header">
        <div>
          <h2 className="card-title">Statement Import &amp; Reconciliation</h2>
          <p className="card-subtitle">
            Upload CSV/XLSX M-Pesa or bank statements, match against posted ledger entries, and
            investigate discrepancies without altering posted ledger history.
          </p>
        </div>
      </div>

      <div className="status-banner" style={{ marginBottom: '0.75rem' }}>
        <strong>Reconciliation Policy:</strong>{' '}
        {reconciliationPolicy === 'INTERNAL_ONLY'
          ? 'Internal Ledger Only — This account operates using internal bookkeeping without mandatory external bank/M-Pesa statements. Absence of external statements is not an integrity failure, and internal balances are not presented as externally verified.'
          : reconciliationPolicy === 'EXTERNAL_RECONCILIATION_REQUIRED'
            ? 'External Reconciliation Required — Unreconciled posted transactions and unresolved discrepancies are reported as governance warnings.'
            : 'External Reconciliation Optional — You can import statements when available; internal ledger bookkeeping remains usable without an imported statement.'}
      </div>

      {feedback && <div className="status-banner status-success">{feedback}</div>}
      {error && (
        <div className="status-banner status-error" role="alert">
          {error}
        </div>
      )}

      {canReconcile && isAccountActive && (
        <div className="form-grid" style={{ marginTop: '0.75rem' }}>
          <form className="form-stack subcard" onSubmit={handleUploadPreview}>
            <h3 className="card-title">1. Upload External Statement</h3>
            <div className="field">
              <label htmlFor="rec-src">Source Type</label>
              <select
                id="rec-src"
                value={sourceType}
                onChange={(e) =>
                  setSourceType(e.target.value as 'MPESA' | 'BANK' | 'CASH' | 'OTHER')
                }
              >
                <option value="MPESA">M-Pesa Statement</option>
                <option value="BANK">Bank Statement</option>
                <option value="CASH">Cash Book</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="rec-file">Statement File (CSV or XLSX)</label>
              <input
                id="rec-file"
                type="file"
                accept=".csv,.xlsx"
                onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
              />
            </div>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="rec-open">Opening Balance ({currency})</label>
                <input
                  id="rec-open"
                  type="text"
                  value={openingBal}
                  onChange={(e) => setOpeningBal(e.target.value)}
                  placeholder="Optional"
                />
              </div>
              <div className="field">
                <label htmlFor="rec-close">Closing Balance ({currency})</label>
                <input
                  id="rec-close"
                  type="text"
                  value={closingBal}
                  onChange={(e) => setClosingBal(e.target.value)}
                  placeholder="Optional"
                />
              </div>
            </div>
            <button type="submit" className="btn btn-sm">
              Upload &amp; Preview
            </button>
          </form>

          <form className="form-stack subcard" onSubmit={handleCreateSession}>
            <h3 className="card-title">2. Start Reconciliation Session</h3>
            <div className="field">
              <label htmlFor="rec-stmt">Imported Statement</label>
              <select
                id="rec-stmt"
                value={sessionStatementId}
                onChange={(e) => setSessionStatementId(e.target.value)}
              >
                <option value="">All imported entries in period</option>
                {statements
                  .filter((s) => s.status === 'IMPORTED')
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.sourceType} · {s.uploadedFile.originalName} ({s._count?.transactions ?? 0}{' '}
                      rows)
                    </option>
                  ))}
              </select>
            </div>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="rec-pstart">Period Start</label>
                <input
                  id="rec-pstart"
                  type="date"
                  value={periodStart}
                  onChange={(e) => setPeriodStart(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="rec-pend">Period End</label>
                <input
                  id="rec-pend"
                  type="date"
                  value={periodEnd}
                  onChange={(e) => setPeriodEnd(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="rec-notes">Session Notes</label>
              <input
                id="rec-notes"
                type="text"
                value={sessionNotes}
                onChange={(e) => setSessionNotes(e.target.value)}
                placeholder="Monthly bank/M-Pesa check"
              />
            </div>
            <button type="submit" className="btn btn-sm">
              Create Session &amp; Auto-Match
            </button>
          </form>
        </div>
      )}

      {preview && (
        <div className="subcard" style={{ marginTop: '1rem' }}>
          <div className="card-header">
            <div>
              <h3 className="card-title">
                Import Preview: {preview.statement.uploadedFile.originalName}
              </h3>
              <p className="card-subtitle">
                Valid rows: {preview.validRowCount} · Errors: {preview.errorCount} · Duplicate
                flags: {preview.duplicateCount}
              </p>
            </div>
            {preview.validRowCount > 0 && canReconcile && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void handleConfirmImport(preview.statement.id)}
              >
                Confirm Import ({preview.validRowCount} rows)
              </button>
            )}
          </div>
          {preview.validationErrors.length > 0 && (
            <div className="status-banner status-error" role="alert">
              {preview.validationErrors
                .slice(0, 5)
                .map((e) => `Row ${e.rowNumber}: ${e.message}`)
                .join(' | ')}
            </div>
          )}
        </div>
      )}

      {statements.length > 0 && (
        <>
          <h3 className="card-title" style={{ marginTop: '1.25rem' }}>
            Statements ({statements.length})
          </h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>File</th>
                  <th>Source / Format</th>
                  <th>Rows</th>
                  <th>Status</th>
                  {canReconcile && <th>Action</th>}
                </tr>
              </thead>
              <tbody>
                {statements.map((st) => (
                  <tr key={st.id}>
                    <td>{st.uploadedFile.originalName}</td>
                    <td>
                      {st.sourceType} ({st.fileFormat})
                    </td>
                    <td>{st._count?.transactions ?? 0}</td>
                    <td>
                      <span className="pill">{st.status}</span>
                    </td>
                    {canReconcile && (
                      <td>
                        <div className="action-row">
                          {st.status === 'PREVIEWED' && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => void handleConfirmImport(st.id)}
                            >
                              Confirm Import
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() =>
                              void handleDownloadStatement(st.id, st.uploadedFile.originalName)
                            }
                          >
                            Download
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {sessions.length > 0 && (
        <>
          <h3 className="card-title" style={{ marginTop: '1.25rem' }}>
            Reconciliation Sessions ({sessions.length})
          </h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Period</th>
                  <th>Statement</th>
                  <th>Matches</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td>
                      {s.periodStart.slice(0, 10)} → {s.periodEnd.slice(0, 10)}
                    </td>
                    <td>{s.statement ? s.statement.uploadedFile.originalName : 'Period-wide'}</td>
                    <td>{s._count?.matches ?? 0}</td>
                    <td>
                      <span className="pill">{s.status}</span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void handleOpenSession(s.id)}
                      >
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {activeSession && (
        <div className="subcard" style={{ marginTop: '1.25rem' }}>
          <div className="card-header">
            <div>
              <h3 className="card-title">
                Session Workspace ({activeSession.session.status})
              </h3>
              <p className="card-subtitle">
                External Inflows: {currency} {activeSession.summary.externalInflows} · External
                Outflows: {currency} {activeSession.summary.externalOutflows} · Internal Inflows:{' '}
                {currency} {activeSession.summary.internalInflows} · Internal Outflows: {currency}{' '}
                {activeSession.summary.internalOutflows}
              </p>
            </div>
            <div className="action-row">
              {canExport && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handleExportCsv()}
                >
                  Export CSV Report
                </button>
              )}
              {canReconcile && (
                <>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void handleCompleteSession('RECONCILED')}
                  >
                    Mark Reconciled
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void handleCompleteSession('PARTIALLY_RECONCILED')}
                  >
                    Save Partial
                  </button>
                </>
              )}
            </div>
          </div>

          <dl className="metrics-grid">
            <div className="metric">
              <dt>Confirmed Matches</dt>
              <dd>{activeSession.summary.matchedCount}</dd>
            </div>
            <div className="metric">
              <dt>Suggested Matches</dt>
              <dd>{activeSession.summary.suggestedCount}</dd>
            </div>
            <div className="metric">
              <dt>Unmatched External</dt>
              <dd>{activeSession.summary.unmatchedExternalCount}</dd>
            </div>
            <div className="metric">
              <dt>Missing from Statement</dt>
              <dd>{activeSession.summary.unmatchedInternalCount}</dd>
            </div>
          </dl>

          {activeSession.discrepancies.length > 0 && (
            <div className="status-banner status-error" role="alert" style={{ marginTop: '0.75rem' }}>
              <strong>Discrepancies ({activeSession.discrepancies.length}):</strong>{' '}
              {activeSession.discrepancies.map((d) => d.message).join(' | ')}
            </div>
          )}

          {activeSession.matches.length > 0 && (
            <>
              <h4 className="card-title" style={{ marginTop: '1rem' }}>
                Matched &amp; Suggested Pairs ({activeSession.matches.length})
              </h4>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>External Entry</th>
                      <th>Internal Ledger Tx</th>
                      <th>Amount</th>
                      <th>Type / Status</th>
                      {canReconcile && <th>Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {activeSession.matches.map((m) => (
                      <tr key={m.id}>
                        <td>
                          {m.externalTransaction.transactionDate.slice(0, 10)} ·{' '}
                          {m.externalTransaction.reference ?? m.externalTransaction.description}
                        </td>
                        <td>
                          {m.internalTransaction.transactionNumber} ·{' '}
                          {m.internalTransaction.description}
                        </td>
                        <td>
                          {currency} {m.matchedAmount}
                        </td>
                        <td>
                          <span className="pill">
                            {m.matchType} · {m.status}
                          </span>
                        </td>
                        {canReconcile && (
                          <td>
                            {m.status === 'SUGGESTED' && (
                              <div className="action-row">
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() => void handleDecideMatch(m.id, 'CONFIRMED')}
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => void handleDecideMatch(m.id, 'REJECTED')}
                                >
                                  Reject
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm"
                                  onClick={() => void handleDecideMatch(m.id, 'DISPUTED')}
                                >
                                  Dispute
                                </button>
                              </div>
                            )}
                            {m.status === 'CONFIRMED' && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => void handleDecideMatch(m.id, 'REJECTED')}
                              >
                                Reverse Match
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

          {activeSession.unmatchedExternal.length > 0 && (
            <>
              <h4 className="card-title" style={{ marginTop: '1rem' }}>
                Unmatched Statement Entries ({activeSession.unmatchedExternal.length})
              </h4>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Date / Ref</th>
                      <th>Description</th>
                      <th>Direction / Amount</th>
                      <th>Status</th>
                      {canReconcile && <th>Manual Match / Investigate</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {activeSession.unmatchedExternal.map((ext) => (
                      <tr key={ext.id}>
                        <td>
                          {ext.transactionDate.slice(0, 10)} · {ext.reference ?? '—'}
                        </td>
                        <td>{ext.description}</td>
                        <td>
                          {ext.direction} {currency} {ext.amount}
                        </td>
                        <td>
                          <span className="pill">{ext.reconciliationStatus}</span>
                        </td>
                        {canReconcile && (
                          <td>
                            <div className="action-row">
                              <select
                                aria-label={`Match target for row ${ext.rowNumber}`}
                                value={manualTargets[ext.id] ?? ''}
                                onChange={(e) =>
                                  setManualTargets((prev) => ({
                                    ...prev,
                                    [ext.id]: e.target.value,
                                  }))
                                }
                              >
                                <option value="">Select ledger tx...</option>
                                {activeSession.unmatchedInternal.map((intl) => (
                                  <option key={intl.id} value={intl.id}>
                                    {intl.transactionNumber} ({intl.direction} {intl.amount})
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => void handleManualMatch(ext.id)}
                              >
                                Match
                              </button>
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                onClick={() => void handleDisputeExternal(ext.id)}
                              >
                                Flag Discrepancy
                              </button>
                            </div>
                            {disputeTargetId === ext.id && (
                              <div className="action-row" style={{ marginTop: '0.4rem' }}>
                                <input
                                  type="text"
                                  aria-label={`Investigation note for row ${ext.rowNumber}`}
                                  value={disputeReason}
                                  onChange={(e) => setDisputeReason(e.target.value)}
                                  placeholder="Investigation note (min 3 chars)"
                                />
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm"
                                  onClick={() => void handleDisputeExternal(ext.id)}
                                >
                                  Submit Discrepancy
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => {
                                    setDisputeTargetId(null);
                                    setDisputeReason('');
                                  }}
                                >
                                  Cancel
                                </button>
                              </div>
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

          {activeSession.unmatchedInternal.length > 0 && (
            <>
              <h4 className="card-title" style={{ marginTop: '1rem' }}>
                Ledger Transactions Missing from Statement (
                {activeSession.unmatchedInternal.length})
              </h4>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Tx #</th>
                      <th>Date</th>
                      <th>Description</th>
                      <th>Direction / Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeSession.unmatchedInternal.map((intl) => (
                      <tr key={intl.id}>
                        <td>{intl.transactionNumber}</td>
                        <td>{intl.transactionDate.slice(0, 10)}</td>
                        <td>{intl.description}</td>
                        <td>
                          {intl.direction} {currency} {intl.amount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
