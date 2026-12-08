import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AccountOverviewTab } from './components/account/AccountOverviewTab';
import { FundraisingPanel } from './components/products/FundraisingPanel';
import { ReconciliationPanel } from './components/products/ReconciliationPanel';
import { NotificationsPage } from './pages/NotificationsPage';

describe('Phase 6 Frontend Integration', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('displays "Target not set" instead of 0% when fundraising campaign has no target', async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/accounts/acct-1/fundraising')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            financialAccountId: 'acct-1',
            name: 'Open Harambee',
            description: null,
            currency: 'KES',
            contributionVisibility: 'TRANSPARENT',
            campaign: null,
            targetAmount: '0.00',
            totalPledged: '0.00',
            totalReceived: '1500.00',
            outstandingPledges: '0.00',
            totalApprovedExpenses: '0.00',
            totalPaidExpenses: '0.00',
            remainingRecordedBalance: '1500.00',
            completionPercentage: null,
            myTotalPledged: '0.00',
            myTotalContributed: '1500.00',
            canViewIndividualContributions: true,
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
      expect(screen.getAllByText(/Target not set/i).length).toBeGreaterThanOrEqual(2);
    });
    expect(screen.queryByText(/null%/i)).not.toBeInTheDocument();
  });

  it('locks submit button and reuses same idempotencyKey when retrying failed contribution', async () => {
    const capturedKeys: string[] = [];
    let attempt = 0;

    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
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
            contributionVisibility: 'TRANSPARENT',
            campaign: null,
            targetAmount: '10000.00',
            totalPledged: '0.00',
            totalReceived: '0.00',
            outstandingPledges: '0.00',
            totalApprovedExpenses: '0.00',
            totalPaidExpenses: '0.00',
            remainingRecordedBalance: '0.00',
            completionPercentage: '0.00',
            myTotalPledged: '0.00',
            myTotalContributed: '0.00',
            canViewIndividualContributions: true,
          }),
        } as Response;
      }
      if (url.endsWith('/accounts/acct-1/pledges') || url.endsWith('/accounts/acct-1/contributions')) {
        if (init?.method === 'POST') {
          attempt += 1;
          const body = JSON.parse(String(init.body));
          capturedKeys.push(body.idempotencyKey);
          if (attempt === 1) {
            return {
              ok: false,
              status: 504,
              json: async () => ({ message: 'Gateway timeout' }),
            } as Response;
          }
          return {
            ok: true,
            status: 201,
            json: async () => ({ id: 'ct-1', amount: '1500.00' }),
          } as Response;
        }
        return { ok: true, status: 200, json: async () => [] } as Response;
      }
      return { ok: false, status: 404, json: async () => ({ error: 'Not found' }) } as Response;
    });

    render(
      <FundraisingPanel
        accountId="acct-1"
        currency="KES"
        permissions={['VIEW_ACCOUNT', 'RECORD_TRANSACTION']}
        onLedgerUpdated={jest.fn().mockResolvedValue(undefined)}
      />,
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/^Amount \(KES\)$/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/^Amount \(KES\)$/i), { target: { value: '1500.00' } });
    fireEvent.click(screen.getByRole('button', { name: /Post Contribution/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Gateway timeout/i);
    });

    // Retry same submission
    fireEvent.click(screen.getByRole('button', { name: /Post Contribution/i }));
    await waitFor(() => {
      expect(screen.getByText(/Contribution recorded and posted/i)).toBeInTheDocument();
    });

    expect(capturedKeys).toHaveLength(2);
    expect(capturedKeys[0]).toBeTruthy();
    expect(capturedKeys[0]).toBe(capturedKeys[1]);
  });

  it('renders INTERNAL_ONLY reconciliation policy and disables writes on CLOSED accounts', async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/accounts/acct-1/statements') || url.endsWith('/accounts/acct-1/reconciliation/sessions')) {
        return { ok: true, status: 200, json: async () => [] } as Response;
      }
      return { ok: false, status: 404, json: async () => ({ error: 'Not found' }) } as Response;
    });

    render(
      <ReconciliationPanel
        accountId="acct-1"
        currency="KES"
        accountStatus="CLOSED"
        reconciliationPolicy="INTERNAL_ONLY"
        permissions={['VIEW_ACCOUNT', 'RECONCILE_TRANSACTIONS']}
        onLedgerUpdated={jest.fn().mockResolvedValue(undefined)}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Internal Ledger Only/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Upload External Statement/i)).not.toBeInTheDocument();
  });

  it('renders NotificationsPage and marks a notification as read', async () => {
    let isRead = false;
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/notifications/n-1/read') && init?.method === 'POST') {
        isRead = true;
        return { ok: true, status: 200, json: async () => ({ id: 'n-1', isRead: true }) } as Response;
      }
      if (url.includes('/notifications')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              {
                id: 'n-1',
                userId: 'u-1',
                groupId: 'g-1',
                financialAccountId: 'acct-1',
                type: 'CONTRIBUTION_RECORDED',
                title: 'New Contribution',
                message: 'KES 1500.00 received.',
                isRead,
                readAt: isRead ? new Date().toISOString() : null,
                createdAt: new Date().toISOString(),
                group: { id: 'g-1', name: 'Harambee Group' },
                financialAccount: { id: 'acct-1', name: 'Medical Fund', accountType: 'FUNDRAISING' },
              },
            ],
            total: 1,
            unreadCount: isRead ? 0 : 1,
            limit: 50,
            offset: 0,
          }),
        } as Response;
      }
      return { ok: false, status: 404, json: async () => ({ error: 'Not found' }) } as Response;
    });

    render(
      <MemoryRouter>
        <NotificationsPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/New Contribution/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/1 unread notification/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Mark Read/i }));
    await waitFor(() => {
      expect(screen.getByText(/0 unread notifications/i)).toBeInTheDocument();
    });
  });

  it('distinguishes INTERNAL_ONLY policy in AccountOverviewTab', () => {
    render(
      <AccountOverviewTab
        account={{
          id: 'acct-1',
          groupId: 'g-1',
          name: 'Cash Kitty',
          accountType: 'FUNDRAISING',
          description: null,
          purpose: null,
          currency: 'KES',
          status: 'ACTIVE',
          contributionVisibility: 'TRANSPARENT',
          reconciliationPolicy: 'INTERNAL_ONLY',
          createdAt: new Date().toISOString(),
          recordedBalance: '2500.00',
          postedTransactionCount: 2,
          memberCount: 3,
          currentUserRole: { id: 'r-1', code: 'OWNER', name: 'Group Owner' },
          permissions: ['VIEW_ACCOUNT'],
          totalDebits: '2500.00',
          totalCredits: '2500.00',
          isLedgerBalanced: true,
        }}
        ledger={{
          financialAccountId: 'acct-1',
          recordedBalance: '2500.00',
          totalDebits: '2500.00',
          totalCredits: '2500.00',
          isBalanced: true,
          accounts: [],
        }}
        integrityReport={null}
        reconciliationSessions={[]}
        productOverview={{}}
        onSelectTab={jest.fn()}
      />,
    );

    expect(screen.getByText(/Internal ledger only \(not required\)/i)).toBeInTheDocument();
  });
});
