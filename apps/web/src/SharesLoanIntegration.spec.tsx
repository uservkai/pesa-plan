import { render, screen, waitFor } from '@testing-library/react';
import { SavingsLendingPanel } from './components/products/SavingsLendingPanel';
import { SharesPanel } from './components/products/SharesPanel';

describe('Shares Investment & Savings/Loans Integration UI', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('renders SharesPanel pool position, obligations, and loan offset settlement statement', async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/shares/summary')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            financialAccountId: 'sh-1',
            currency: 'KES',
            configuration: {
              id: 'cfg-1',
              shareValue: '1000.00',
              minShares: 1,
              maxShares: null,
              allowMemberSelfPurchase: true,
              contributionFrequency: 'MONTHLY',
              allowTransfer: true,
              allowRedemption: true,
              distributionMethod: 'TIME_WEIGHTED_SHARES',
            },
            totalShares: '10.00',
            totalShareValue: '10000.00',
            totalCapitalContributed: '6000.00',
            recordedBalance: '8000.00',
            poolPosition: {
              totalPoolPosition: '16000.00',
              cashAvailable: '8000.00',
              outstandingLoanPrincipal: '8000.00',
              outstandingLoanInterest: '400.00',
              outstandingLoanPenalties: '0.00',
              pendingDisbursements: '0.00',
              requiredReserves: '1600.00',
              availableForNewLoans: '4800.00',
              maxIndividualLoan: '20000.00',
            },
            myShares: '2.00',
            myShareValue: '2000.00',
            shareholdings: [],
          }),
        } as Response;
      }
      if (url.endsWith('/shares/distributions')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: 'dist-1',
              totalIncome: '50000.00',
              totalExpenses: '0.00',
              distributableSurplus: '50000.00',
              distributedAmount: '50000.00',
              totalLoanOffsets: '20000.00',
              netPayableAmount: '30000.00',
              allocationMethod: 'TIME_WEIGHTED_SHARES',
              status: 'PENDING_APPROVAL',
              createdAt: '2026-12-08T10:00:00.000Z',
              allocations: [
                {
                  id: 'al-1',
                  userId: 'u-1',
                  eligibleShares: '10.00',
                  shareMonths: '120.00',
                  grossEntitlement: '50000.00',
                  amount: '50000.00',
                  loanOffsetPrincipal: '18000.00',
                  loanOffsetInterest: '2000.00',
                  loanOffsetPenalties: '0.00',
                  totalLoanOffset: '20000.00',
                  netPayable: '30000.00',
                  paymentStatus: 'PENDING',
                  user: { id: 'u-1', fullName: 'Amina Wanjiku', email: 'amina@example.com' },
                },
              ],
            },
          ],
        } as Response;
      }
      return { ok: true, status: 200, json: async () => [] } as Response;
    });

    render(
      <SharesPanel
        accountId="sh-1"
        currency="KES"
        permissions={['VIEW_ACCOUNT']}
        onLedgerUpdated={jest.fn().mockResolvedValue(undefined)}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Share-Based Savings & Group Investment Pool/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Available for Lending/i)).toBeInTheDocument();
    expect(screen.getByText(/KES 4800.00/i)).toBeInTheDocument();
    // Member can submit share purchase because allowMemberSelfPurchase is true
    expect(screen.getByRole('button', { name: /Submit Share Purchase/i })).toBeInTheDocument();
    // Settlement statement shows loan offset and net payable
    expect(screen.getByText(/Amina Wanjiku/i)).toBeInTheDocument();
    expect(screen.getAllByText(/KES 30000.00/i).length).toBeGreaterThan(0);
  });

  it('renders SavingsLendingPanel with linked Share-Based Savings funding pool', async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/savings')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            financialAccountId: 'sl-1',
            currency: 'KES',
            totalSavingsBalance: '5000.00',
            mySavingsBalance: '1000.00',
            memberBalances: [],
            records: [],
          }),
        } as Response;
      }
      if (url.endsWith('/loans/configuration')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            configuration: {
              id: 'lc-1',
              fundingAccountId: 'sh-1',
              fundingAccount: {
                id: 'sh-1',
                name: 'Baraka Investment Pool',
                accountType: 'SHARE_SAVINGS',
                status: 'ACTIVE',
                currency: 'KES',
              },
              monthlyInterestRate: '2.5',
              interestMethod: 'DECLINING_PRINCIPAL_SIMPLE',
              repaymentAllocation: 'INTEREST_FIRST',
              allowPartialRepayment: true,
              roundingDecimals: 2,
            },
            eligibleFundingAccounts: [
              { id: 'sh-1', name: 'Baraka Investment Pool', currency: 'KES', status: 'ACTIVE' },
            ],
            poolPosition: {
              totalPoolPosition: '100000.00',
              cashAvailable: '60000.00',
              outstandingLoanPrincipal: '40000.00',
              outstandingLoanInterest: '0.00',
              outstandingLoanPenalties: '0.00',
              pendingDisbursements: '0.00',
              requiredReserves: '10000.00',
              availableForNewLoans: '40000.00',
              maxIndividualLoan: null,
            },
          }),
        } as Response;
      }
      return { ok: true, status: 200, json: async () => [] } as Response;
    });

    render(
      <SavingsLendingPanel
        accountId="sl-1"
        currency="KES"
        permissions={['VIEW_ACCOUNT', 'MANAGE_ACCOUNT_SETTINGS']}
        onLedgerUpdated={jest.fn().mockResolvedValue(undefined)}
      />,
    );

    await waitFor(() => {
      expect(screen.getAllByText(/Baraka Investment Pool/i).length).toBeGreaterThan(0);
    });
    expect(screen.getByText(/Pool Available for New Loans/i)).toBeInTheDocument();
    expect(screen.getByText(/KES 40000.00/i)).toBeInTheDocument();
  });
});
