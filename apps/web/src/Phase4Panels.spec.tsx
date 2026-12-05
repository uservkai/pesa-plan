import { render, screen, waitFor } from '@testing-library/react';
import { ExpensesPanel } from './components/products/ExpensesPanel';
import { FundraisingPanel } from './components/products/FundraisingPanel';
import { SavingsLendingPanel } from './components/products/SavingsLendingPanel';
import { SharesPanel } from './components/products/SharesPanel';
import { WelfarePanel } from './components/products/WelfarePanel';

describe('Phase 4 Product Panels UI', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('renders FundraisingPanel in PRIVATE mode and hides Record Contribution without RECORD_TRANSACTION', async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/accounts/acct-1/fundraising')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            financialAccountId: 'acct-1',
            name: 'Medical Harambee',
            description: null,
            currency: 'KES',
            contributionVisibility: 'PRIVATE',
            campaign: null,
            targetAmount: '500000.00',
            totalPledged: '100000.00',
            totalReceived: '40000.00',
            outstandingPledges: '60000.00',
            totalApprovedExpenses: '0.00',
            totalPaidExpenses: '0.00',
            remainingRecordedBalance: '40000.00',
            completionPercentage: '8.00',
            myTotalPledged: '10000.00',
            myTotalContributed: '5000.00',
            canViewIndividualContributions: false,
          }),
        } as Response;
      }
      if (url.endsWith('/accounts/acct-1/pledges') || url.endsWith('/accounts/acct-1/contributions')) {
        return { ok: true, status: 200, json: async () => [] } as Response;
      }
      return { ok: false, status: 404, json: async () => ({ error: 'Not found' }) } as Response;
    });

    render(
      <FundraisingPanel
        accountId="acct-1"
        currency="KES"
        permissions={['VIEW_ACCOUNT']}
        onLedgerUpdated={jest.fn().mockResolvedValue(undefined)}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Fundraising \/ Harambee Dashboard/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Private contribution visibility is enabled/i)).toBeInTheDocument();
    expect(screen.getByText(/KES 500000.00/i)).toBeInTheDocument();
    expect(screen.queryByText(/Record Contribution/i)).not.toBeInTheDocument();
  });

  it('renders ExpensesPanel with approval rule and gates Approve/Pay actions by permission', async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/accounts/acct-1/expenses/approval-rule')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ requiredApprovals: 2, allowSelfApproval: false }),
        } as Response;
      }
      if (url.endsWith('/accounts/acct-1/expenses')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: 'exp-1',
              title: 'Hospital Deposit',
              description: 'INV-100',
              category: 'Medical',
              payee: 'KNH',
              amount: '5000.00',
              currency: 'KES',
              paymentMethod: null,
              paymentReference: null,
              status: 'PENDING_APPROVAL',
              createdAt: '2026-12-05T10:00:00.000Z',
              submittedBy: { id: 'u-1', fullName: 'Jane Doe', email: 'jane@example.com' },
              paidBy: null,
              paymentTransaction: null,
              approvalRequest: null,
            },
          ],
        } as Response;
      }
      return { ok: false, status: 404, json: async () => ({ error: 'Not found' }) } as Response;
    });

    render(
      <ExpensesPanel
        accountId="acct-1"
        currency="KES"
        permissions={['VIEW_ACCOUNT', 'RECORD_EXPENSE']}
        onLedgerUpdated={jest.fn().mockResolvedValue(undefined)}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Hospital Deposit/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Required approvals: 2/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Approve/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Pay & Post/i })).not.toBeInTheDocument();
  });

  it('renders SharesPanel, SavingsLendingPanel, and WelfarePanel from backend API data', async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/accounts/acct-2/shares/summary')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            financialAccountId: 'acct-2',
            currency: 'KES',
            configuration: {
              id: 'sc-1',
              shareValue: '1000.00',
              minShares: 1,
              maxShares: 100,
              contributionFrequency: 'MONTHLY',
              allowTransfer: true,
              allowRedemption: true,
              distributionMethod: 'PROPORTIONAL_SHARES',
            },
            totalShares: '10.00',
            totalShareValue: '10000.00',
            recordedBalance: '10000.00',
            myShares: '4.00',
            myShareValue: '4000.00',
            shareholdings: [],
          }),
        } as Response;
      }
      if (
        url.endsWith('/accounts/acct-2/shares/transactions') ||
        url.endsWith('/accounts/acct-2/shares/distributions') ||
        url.endsWith('/accounts/acct-3/loans/applications') ||
        url.endsWith('/accounts/acct-3/loans')
      ) {
        return { ok: true, status: 200, json: async () => [] } as Response;
      }
      if (url.endsWith('/accounts/acct-3/savings')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            financialAccountId: 'acct-3',
            currency: 'KES',
            withdrawalRules: { allowWithdrawals: true, minRemainingBalance: '500.00' },
            totalSavingsBalance: '25000.00',
            mySavingsBalance: '5000.00',
            memberBalances: [],
            records: [],
          }),
        } as Response;
      }
      if (url.endsWith('/accounts/acct-3/loans/configuration')) {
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
      if (url.endsWith('/accounts/acct-4/welfare/summary')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            financialAccountId: 'acct-4',
            currency: 'KES',
            rules: {
              minContributionTotal: '1000.00',
              maxAssistanceAmount: '15000.00',
              waitingPeriodDays: 30,
              allowSelfApproval: false,
            },
            totalContributed: '30000.00',
            myContributed: '3000.00',
            totalApproved: '5000.00',
            totalDisbursed: '5000.00',
            recordedBalance: '25000.00',
            requests: [],
          }),
        } as Response;
      }
      return { ok: false, status: 404, json: async () => ({ error: 'Not found' }) } as Response;
    });

    const onUpdated = jest.fn().mockResolvedValue(undefined);
    render(
      <>
        <SharesPanel
          accountId="acct-2"
          currency="KES"
          permissions={['VIEW_ACCOUNT', 'MANAGE_SHARES']}
          onLedgerUpdated={onUpdated}
        />
        <SavingsLendingPanel
          accountId="acct-3"
          currency="KES"
          permissions={['VIEW_ACCOUNT', 'RECORD_TRANSACTION']}
          onLedgerUpdated={onUpdated}
        />
        <WelfarePanel
          accountId="acct-4"
          currency="KES"
          permissions={['VIEW_ACCOUNT', 'RECORD_TRANSACTION']}
          onLedgerUpdated={onUpdated}
        />
      </>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Share-Based Savings/i)).toBeInTheDocument();
      expect(screen.getByText(/Savings & Lending/i)).toBeInTheDocument();
      expect(screen.getByText(/Welfare & Emergency Fund/i)).toBeInTheDocument();
    });

    expect(screen.getByText(/KES 10000.00/i)).toBeInTheDocument();
    expect(screen.getAllByText(/KES 25000.00/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/KES 30000.00/i)).toBeInTheDocument();
  });
});
