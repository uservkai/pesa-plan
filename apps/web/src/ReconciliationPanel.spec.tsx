import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ReconciliationPanel } from './components/products/ReconciliationPanel';

describe('Phase 5 ReconciliationPanel UI', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('hides upload and session creation controls for users without RECONCILE_TRANSACTIONS', async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/accounts/acct-1/statements')) {
        return { ok: true, status: 200, json: async () => [] } as Response;
      }
      if (url.endsWith('/accounts/acct-1/reconciliation/sessions')) {
        return { ok: true, status: 200, json: async () => [] } as Response;
      }
      return { ok: false, status: 404, json: async () => ({ error: 'Not found' }) } as Response;
    });

    render(
      <ReconciliationPanel
        accountId="acct-1"
        currency="KES"
        permissions={['VIEW_ACCOUNT']}
        onLedgerUpdated={jest.fn().mockResolvedValue(undefined)}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Statement Import & Reconciliation/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Upload External Statement/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Start Reconciliation Session/i)).not.toBeInTheDocument();
  });

  it('renders sessions, inspects session workspace with matches, unmatched entries, and discrepancies', async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/accounts/acct-1/statements')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: 'stmt-1',
              financialAccountId: 'acct-1',
              sourceType: 'MPESA',
              fileFormat: 'CSV',
              openingBalance: '0.00',
              closingBalance: '5000.00',
              status: 'IMPORTED',
              importedAt: '2026-12-05T10:00:00.000Z',
              createdAt: '2026-12-05T10:00:00.000Z',
              uploadedFile: { id: 'uf-1', originalName: 'mpesa-dec.csv', sizeBytes: 512 },
              importedBy: { id: 'u-1', fullName: 'Treasurer', email: 'tr@example.com' },
              _count: { transactions: 2, sessions: 1 },
            },
          ],
        } as Response;
      }
      if (url.endsWith('/accounts/acct-1/reconciliation/sessions')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: 'sess-1',
              financialAccountId: 'acct-1',
              statementId: 'stmt-1',
              periodStart: '2026-12-01T00:00:00.000Z',
              periodEnd: '2026-12-31T23:59:59.000Z',
              openingExternalBalance: '0.00',
              closingExternalBalance: '5000.00',
              status: 'PARTIALLY_RECONCILED',
              completedAt: null,
              notes: null,
              createdAt: '2026-12-05T10:05:00.000Z',
              statement: {
                id: 'stmt-1',
                sourceType: 'MPESA',
                fileFormat: 'CSV',
                uploadedFile: { originalName: 'mpesa-dec.csv' },
              },
              createdBy: { id: 'u-1', fullName: 'Treasurer' },
              completedBy: null,
              _count: { matches: 1 },
            },
          ],
        } as Response;
      }
      if (url.endsWith('/accounts/acct-1/reconciliation/sessions/sess-1')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            session: {
              id: 'sess-1',
              status: 'PARTIALLY_RECONCILED',
              periodStart: '2026-12-01T00:00:00.000Z',
              periodEnd: '2026-12-31T23:59:59.000Z',
            },
            matches: [
              {
                id: 'm-1',
                externalTransactionId: 'ext-1',
                internalTransactionId: 'int-1',
                matchType: 'EXACT_REFERENCE',
                status: 'SUGGESTED',
                matchedAmount: '5000.00',
                rejectionReason: null,
                externalTransaction: {
                  id: 'ext-1',
                  rowNumber: 2,
                  transactionDate: '2026-12-05T10:00:00.000Z',
                  reference: 'MPESA-001',
                  description: 'Member contribution',
                  amount: '5000.00',
                  direction: 'INFLOW',
                  isDuplicateFlag: false,
                  reconciliationStatus: 'SUGGESTED',
                },
                internalTransaction: {
                  id: 'int-1',
                  transactionNumber: 'TXN-001',
                  category: 'CONTRIBUTION',
                  amount: '5000.00',
                  externalReference: 'MPESA-001',
                  description: 'Harambee payment',
                  transactionDate: '2026-12-05T10:00:00.000Z',
                  verificationStatus: 'RECORDED',
                },
                confirmedBy: null,
              },
            ],
            unmatchedExternal: [
              {
                id: 'ext-2',
                rowNumber: 3,
                transactionDate: '2026-12-06T10:00:00.000Z',
                reference: 'MPESA-FEE',
                description: 'Transaction charge',
                amount: '50.00',
                direction: 'OUTFLOW',
                isDuplicateFlag: false,
                reconciliationStatus: 'UNMATCHED',
              },
            ],
            unmatchedInternal: [],
            discrepancies: [
              {
                type: 'AMOUNT_DISCREPANCY',
                externalTransactionId: 'ext-2',
                message: 'Unmatched charge MPESA-FEE requires review.',
              },
            ],
            summary: {
              totalExternalRows: 2,
              totalInternalTransactions: 1,
              matchedCount: 0,
              suggestedCount: 1,
              unmatchedExternalCount: 1,
              unmatchedInternalCount: 0,
              discrepancyCount: 1,
              externalInflows: '5000.00',
              externalOutflows: '50.00',
              internalInflows: '5000.00',
              internalOutflows: '0.00',
            },
          }),
        } as Response;
      }
      return { ok: false, status: 404, json: async () => ({ error: 'Not found' }) } as Response;
    });

    render(
      <ReconciliationPanel
        accountId="acct-1"
        currency="KES"
        permissions={['VIEW_ACCOUNT', 'RECONCILE_TRANSACTIONS', 'EXPORT_REPORTS']}
        onLedgerUpdated={jest.fn().mockResolvedValue(undefined)}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Inspect/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Inspect/i }));

    await waitFor(() => {
      expect(screen.getByText(/Session Workspace/i)).toBeInTheDocument();
    });

    expect(screen.getByText(/Unmatched charge MPESA-FEE requires review/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Confirm/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Flag Discrepancy/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Export CSV Report/i })).toBeInTheDocument();
  });

  it('validates missing file on upload and handles API errors gracefully', async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/accounts/acct-1/statements')) {
        return { ok: true, status: 200, json: async () => [] } as Response;
      }
      if (url.endsWith('/accounts/acct-1/reconciliation/sessions')) {
        return { ok: true, status: 200, json: async () => [] } as Response;
      }
      return { ok: false, status: 500, json: async () => ({ error: 'Server error' }) } as Response;
    });

    render(
      <ReconciliationPanel
        accountId="acct-1"
        currency="KES"
        permissions={['VIEW_ACCOUNT', 'RECONCILE_TRANSACTIONS']}
        onLedgerUpdated={jest.fn().mockResolvedValue(undefined)}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Upload & Preview/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Upload & Preview/i }));
    await waitFor(() => {
      expect(screen.getByText(/Select a CSV or XLSX statement file first/i)).toBeInTheDocument();
    });
  });
});
