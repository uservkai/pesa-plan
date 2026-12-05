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
        url.endsWith('/accounts/acct-1/expenses')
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

    expect(screen.getAllByText(/KES 1500.00/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('BALANCED')).toBeInTheDocument();
    expect(screen.getByText(/Immutable Audit Trail/i)).toBeInTheDocument();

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
});
