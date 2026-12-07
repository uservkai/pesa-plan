import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AccountDetailPage } from './pages/AccountDetailPage';
import { AccountsPage } from './pages/AccountsPage';

const mockActiveGroup = {
  id: 'grp-1',
  name: 'Umoja Welfare',
  slug: 'umoja-welfare',
  currency: 'KES',
  permissions: ['MANAGE_ACCOUNT_SETTINGS', 'VIEW_ACCOUNT'],
  currentUserRole: { id: 'r-1', code: 'OWNER', name: 'Group Owner' },
};

jest.mock('./context/AuthContext', () => ({
  useAuth: () => ({
    activeGroup: mockActiveGroup,
  }),
}));

describe('Phase 3 Financial Accounts & Ledger UI', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('shows empty state on AccountsPage and validates account creation', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [],
    } as Response);

    render(
      <MemoryRouter>
        <AccountsPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByText(/No accessible financial accounts found in Umoja Welfare/i),
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Create Financial Account/i }));
    fireEvent.change(screen.getByLabelText(/Account name/i), { target: { value: 'A' } });
    fireEvent.submit(
      screen.getByRole('button', { name: /Save Financial Account/i }).closest('form')!,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Account name must be at least 2 characters/i,
    );
  });

  it('renders AccountDetailPage with balance, ledger, and validates unbalanced journal lines', async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/accounts/acct-1')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: 'acct-1',
            groupId: 'grp-1',
            name: 'Welfare Harambee',
            accountType: 'FUNDRAISING',
            description: 'Medical support',
            purpose: 'Hospital bills',
            currency: 'KES',
            status: 'ACTIVE',
            contributionVisibility: 'TRANSPARENT',
            createdAt: '2026-12-05T08:00:00.000Z',
            recordedBalance: '1500.00',
            totalDebits: '1500.00',
            totalCredits: '1500.00',
            isLedgerBalanced: true,
            postedTransactionCount: 1,
            memberCount: 1,
            currentUserRole: { id: 'r-1', code: 'OWNER', name: 'Group Owner' },
            permissions: [
              'VIEW_ACCOUNT',
              'VIEW_SUMMARY',
              'RECORD_TRANSACTION',
              'MANAGE_TRANSACTIONS',
              'VIEW_AUDIT_LOG',
            ],
          }),
        } as Response;
      }
      if (url.endsWith('/accounts/acct-1/ledger')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            financialAccountId: 'acct-1',
            recordedBalance: '1500.00',
            totalDebits: '1500.00',
            totalCredits: '1500.00',
            isBalanced: true,
            accounts: [
              {
                id: 'la-1',
                code: '1000',
                name: 'Cash & Bank',
                category: 'ASSET',
                normalBalance: 'DEBIT',
                isSystem: true,
                totalDebits: '1500.00',
                totalCredits: '0.00',
                balance: '1500.00',
              },
              {
                id: 'la-2',
                code: '4000',
                name: 'Contributions & Income',
                category: 'INCOME',
                normalBalance: 'CREDIT',
                isSystem: true,
                totalDebits: '0.00',
                totalCredits: '1500.00',
                balance: '1500.00',
              },
            ],
          }),
        } as Response;
      }
      if (
        url.endsWith('/accounts/acct-1/transactions') ||
        url.endsWith('/accounts/acct-1/members') ||
        url.endsWith('/accounts/acct-1/roles') ||
        url.endsWith('/accounts/acct-1/audit-logs') ||
        url.endsWith('/accounts/acct-1/pledges') ||
        url.endsWith('/accounts/acct-1/contributions') ||
        url.endsWith('/accounts/acct-1/expenses') ||
        url.endsWith('/accounts/acct-1/statements') ||
        url.endsWith('/accounts/acct-1/reconciliation/sessions')
      ) {
        return { ok: true, status: 200, json: async () => [] } as Response;
      }
      if (url.endsWith('/accounts/acct-1/fundraising')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            financialAccountId: 'acct-1',
            name: 'Welfare Harambee',
            description: 'Medical support',
            currency: 'KES',
            contributionVisibility: 'TRANSPARENT',
            campaign: null,
            targetAmount: '0.00',
            totalPledged: '0.00',
            totalReceived: '0.00',
            outstandingPledges: '0.00',
            totalApprovedExpenses: '0.00',
            totalPaidExpenses: '0.00',
            remainingRecordedBalance: '1500.00',
            completionPercentage: '0.00',
            myTotalPledged: '0.00',
            myTotalContributed: '0.00',
            canViewIndividualContributions: true,
          }),
        } as Response;
      }
      if (url.endsWith('/accounts/acct-1/expenses/approval-rule')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ requiredApprovals: 1, allowSelfApproval: false }),
        } as Response;
      }
      return { ok: false, status: 404, json: async () => ({ error: 'Not found' }) } as Response;
    });

    render(
      <MemoryRouter initialEntries={['/accounts/acct-1']}>
        <Routes>
          <Route path="/accounts/:accountId" element={<AccountDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Welfare Harambee/i })).toBeInTheDocument();
    });

    // Overview is the default selected tab
    const overviewTab = screen.getByRole('tab', { name: 'Overview' });
    expect(overviewTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByText(/KES 1500.00/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('BALANCED')).toBeInTheDocument();
    expect(screen.getByText(/Recorded Ledger Balance \(Internal\)/i)).toBeInTheDocument();
    expect(screen.getByText('Externally Reconciled Balance')).toBeInTheDocument();
    expect(screen.getByText(/Not yet reconciled/i)).toBeInTheDocument();

    // Conditional tabs for FUNDRAISING: Fundraising shown, other product tabs hidden
    expect(screen.getByRole('tab', { name: 'Fundraising' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Expenses' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Transactions' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Reconciliation' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Audit & Access' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Shares' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Savings & Loans' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Welfare' })).not.toBeInTheDocument();

    // Switch to Audit & Access tab
    fireEvent.click(screen.getByRole('tab', { name: 'Audit & Access' }));
    expect(screen.getByRole('tab', { name: 'Audit & Access' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByText(/Immutable Audit Trail/i)).toBeInTheDocument();

    // Switch to Transactions tab
    fireEvent.click(screen.getByRole('tab', { name: 'Transactions' }));
    expect(screen.getByRole('tab', { name: 'Transactions' })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    // Validation check: unbalanced lines
    fireEvent.change(screen.getByLabelText(/Amount \(KES\)/i), { target: { value: '500.00' } });
    fireEvent.change(screen.getByLabelText(/Description/i), { target: { value: 'Test entry' } });
    const lineAmountInputs = screen.getAllByPlaceholderText('1500.00');
    // First is tx-amount, next two are journal line amounts
    fireEvent.change(lineAmountInputs[1], { target: { value: '500.00' } });
    fireEvent.change(lineAmountInputs[2], { target: { value: '400.00' } });
    fireEvent.submit(
      screen.getByRole('button', { name: /Record Transaction/i }).closest('form')!,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(/Journal lines must be balanced/i);
  });

  it('shows conditional product tabs, integrity report, and transaction origins without duplicate mutations on tab switch', async () => {
    const fetchMock = jest.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/accounts/acct-sl')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: 'acct-sl',
            groupId: 'grp-1',
            name: 'Chama Savings & Loans',
            accountType: 'SAVINGS_LENDING',
            description: 'Member savings and loans',
            purpose: 'Credit facility',
            currency: 'KES',
            status: 'ACTIVE',
            contributionVisibility: 'TRANSPARENT',
            createdAt: '2026-12-05T08:00:00.000Z',
            recordedBalance: '25000.00',
            totalDebits: '25000.00',
            totalCredits: '25000.00',
            isLedgerBalanced: true,
            postedTransactionCount: 2,
            memberCount: 2,
            currentUserRole: { id: 'r-2', code: 'MEMBER', name: 'Account Member' },
            permissions: ['VIEW_ACCOUNT', 'VIEW_SUMMARY'],
          }),
        } as Response;
      }
      if (url.endsWith('/accounts/acct-sl/ledger')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            financialAccountId: 'acct-sl',
            recordedBalance: '25000.00',
            totalDebits: '25000.00',
            totalCredits: '25000.00',
            isBalanced: true,
            accounts: [
              {
                id: 'la-1',
                code: '1000',
                name: 'Cash & Bank',
                category: 'ASSET',
                normalBalance: 'DEBIT',
                isSystem: true,
                totalDebits: '25000.00',
                totalCredits: '0.00',
                balance: '25000.00',
              },
            ],
          }),
        } as Response;
      }
      if (url.endsWith('/accounts/acct-sl/ledger/integrity')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            isHealthy: true,
            recordedBalance: '25000.00',
            isLedgerBalanced: true,
            summary: {
              unpostedCount: 0,
              unreconciledCount: 1,
              openReconDiscrepancies: 0,
              paidExpensesMissingTx: 0,
              paidWelfareMissingTx: 0,
              reversedContributionsNotSynced: 0,
            },
            issues: [
              {
                severity: 'INFO',
                code: 'AWAITING_EXTERNAL_RECONCILIATION',
                message: '1 posted transaction(s) are awaiting external statement reconciliation.',
              },
            ],
          }),
        } as Response;
      }
      if (url.endsWith('/accounts/acct-sl/reconciliation/sessions')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: 'rec-1',
              financialAccountId: 'acct-sl',
              statementId: 'st-1',
              periodStart: '2026-12-01T00:00:00.000Z',
              periodEnd: '2026-12-05T00:00:00.000Z',
              openingExternalBalance: '0.00',
              closingExternalBalance: '24000.00',
              status: 'RECONCILED',
              completedAt: '2026-12-06T10:00:00.000Z',
              notes: null,
              createdAt: '2026-12-06T09:00:00.000Z',
              statement: null,
              createdBy: { id: 'u-1', fullName: 'Jane Doe' },
              completedBy: { id: 'u-1', fullName: 'Jane Doe' },
            },
          ],
        } as Response;
      }
      if (url.endsWith('/accounts/acct-sl/transactions')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: 'tx-manual',
              financialAccountId: 'acct-sl',
              transactionNumber: 'TXN-MAN-1',
              category: 'CONTRIBUTION',
              status: 'POSTED',
              amount: '5000.00',
              currency: 'KES',
              paymentMethod: 'MPESA',
              externalReference: null,
              description: 'Manual opening adjustment',
              transactionDate: '2026-12-01T12:00:00.000Z',
              postedAt: '2026-12-01T12:00:00.000Z',
              reversedAt: null,
              reversalReason: null,
              recordedBy: { id: 'u-1', fullName: 'Jane Doe', email: 'jane@example.com' },
              journalEntries: [],
              references: [],
            },
            {
              id: 'tx-op',
              financialAccountId: 'acct-sl',
              transactionNumber: 'TXN-OP-1',
              category: 'LOAN_DISBURSEMENT',
              status: 'POSTED',
              amount: '20000.00',
              currency: 'KES',
              paymentMethod: 'BANK_TRANSFER',
              externalReference: null,
              description: 'Member loan disbursement',
              transactionDate: '2026-12-02T12:00:00.000Z',
              postedAt: '2026-12-02T12:00:00.000Z',
              reversedAt: null,
              reversalReason: null,
              recordedBy: { id: 'u-1', fullName: 'Jane Doe', email: 'jane@example.com' },
              journalEntries: [],
              references: [
                {
                  id: 'ref-1',
                  provider: 'LOAN_DISBURSEMENT',
                  referenceCode: 'loan-1',
                  rawPayload: {},
                },
              ],
            },
          ],
        } as Response;
      }
      if (url.endsWith('/accounts/acct-sl/savings')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            financialAccountId: 'acct-sl',
            currency: 'KES',
            withdrawalRules: { allowWithdrawals: true, minRemainingBalance: '500.00' },
            totalSavingsBalance: '25000.00',
            mySavingsBalance: '5000.00',
            memberBalances: [],
            records: [],
          }),
        } as Response;
      }
      if (url.endsWith('/accounts/acct-sl/loans/configuration')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: 'lc-1',
            monthlyInterestRate: '2.50',
            interestMethod: 'DECLINING_PRINCIPAL_SIMPLE',
            repaymentAllocation: 'INTEREST_FIRST',
            allowPartialRepayment: true,
            roundingDecimals: 2,
          }),
        } as Response;
      }
      if (
        url.endsWith('/accounts/acct-sl/members') ||
        url.endsWith('/accounts/acct-sl/roles') ||
        url.endsWith('/accounts/acct-sl/loans') ||
        url.endsWith('/accounts/acct-sl/loans/applications')
      ) {
        return { ok: true, status: 200, json: async () => [] } as Response;
      }
      return { ok: false, status: 404, json: async () => ({ error: 'Not found' }) } as Response;
    });

    globalThis.fetch = fetchMock;

    render(
      <MemoryRouter initialEntries={['/accounts/acct-sl']}>
        <Routes>
          <Route path="/accounts/:accountId" element={<AccountDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Chama Savings & Loans/i })).toBeInTheDocument();
    });

    // Conditional tabs: Savings & Loans visible, others hidden
    expect(screen.getByRole('tab', { name: 'Savings & Loans' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Fundraising' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Shares' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Welfare' })).not.toBeInTheDocument();

    // Overview shows integrity report, reconciliation balance distinction, and product summary
    expect(screen.getByText(/Financial Integrity Report/i)).toBeInTheDocument();
    expect(screen.getByText('HEALTHY')).toBeInTheDocument();
    expect(screen.getByText(/KES 24000.00/i)).toBeInTheDocument();
    expect(screen.getByText(/Savings & Loans Summary/i)).toBeInTheDocument();

    // Permissions enforced: Edit Settings and Close Account hidden for MEMBER role
    expect(screen.queryByRole('button', { name: /Edit Settings/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Close Account/i })).not.toBeInTheDocument();

    const callsBeforeTabSwitch = fetchMock.mock.calls.filter(
      ([, init]) => init?.method && init.method !== 'GET',
    ).length;
    expect(callsBeforeTabSwitch).toBe(0);

    // Switch to Transactions tab and verify origin distinction + filter
    fireEvent.click(screen.getByRole('tab', { name: 'Transactions' }));
    expect(screen.getByText('TXN-MAN-1')).toBeInTheDocument();
    expect(screen.getByText('TXN-OP-1')).toBeInTheDocument();
    expect(screen.getByText('Manual Ledger')).toBeInTheDocument();
    expect(screen.getByText(/Operational \(LOAN DISBURSEMENT\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Manual \(1\)/i }));
    expect(screen.getByText('TXN-MAN-1')).toBeInTheDocument();
    expect(screen.queryByText('TXN-OP-1')).not.toBeInTheDocument();

    // Switch to Audit & Access tab and verify VIEW_AUDIT_LOG permission enforcement
    fireEvent.click(screen.getByRole('tab', { name: 'Audit & Access' }));
    expect(screen.getByText(/You do not have permission/i)).toBeInTheDocument();

    // Ensure no POST/PATCH/DELETE occurred during tab switching
    const mutationsAfterTabSwitch = fetchMock.mock.calls.filter(
      ([, init]) => init?.method && init.method !== 'GET',
    ).length;
    expect(mutationsAfterTabSwitch).toBe(0);
  });
});
