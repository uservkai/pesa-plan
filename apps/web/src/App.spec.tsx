import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from './App';

describe('Pesa-plan Web Phase 2 Auth & Group Shell', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('redirects unauthenticated visitors on /dashboard to the sign-in page', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ error: 'Refresh token is missing.' }),
    } as Response);

    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Sign in to Pesa-plan/i })).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: /Create a personal account/i })).toBeInTheDocument();
  });

  it('renders authenticated shell and group switcher when session refreshes', async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            user: {
              id: 'u-1',
              email: 'amina@example.com',
              phone: null,
              fullName: 'Amina Wanjiku',
              status: 'ACTIVE',
              timezone: 'Africa/Nairobi',
              lastLoginAt: null,
              createdAt: '2026-12-05T08:00:00.000Z',
            },
            accessToken: 'jwt-access-token',
            sessionId: 's-1',
          }),
        } as Response;
      }
      if (url.endsWith('/groups')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: 'g-1',
              name: 'Umoja Welfare',
              slug: 'umoja-welfare',
              description: 'Community group',
              category: 'Welfare',
              country: 'KE',
              currency: 'KES',
              contactEmail: null,
              contactPhone: null,
              registrationNumber: null,
              status: 'ACTIVE',
              createdAt: '2026-12-05T08:00:00.000Z',
              memberCount: 3,
              currentUserRole: { id: 'r-1', code: 'TREASURER', name: 'Treasurer' },
              permissions: ['VIEW_ACCOUNT', 'RECORD_TRANSACTION'],
            },
          ],
        } as Response;
      }
      if (url.endsWith('/users/me/invitations')) {
        return { ok: true, status: 200, json: async () => [] } as Response;
      }
      if (url.endsWith('/health')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: 'ok',
            service: 'pesa-plan-api',
            version: '0.1.0',
            database: 'connected',
            defaultCurrency: 'KES',
            timezone: 'Africa/Nairobi',
            timestamp: '2026-12-05T08:00:00.000Z',
          }),
        } as Response;
      }
      return { ok: false, status: 404, json: async () => ({ error: 'Not found' }) } as Response;
    });

    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Welcome back, Amina Wanjiku/i)).toBeInTheDocument();
    });

    expect(screen.getByLabelText(/Switch active group/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /My Groups/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /My Profile/i })).toBeInTheDocument();
  });

  it('renders functional ledger summary and transactions on /transactions and switches accounts cleanly', async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            user: {
              id: 'u-1',
              email: 'amina@example.com',
              phone: null,
              fullName: 'Amina Wanjiku',
              status: 'ACTIVE',
              timezone: 'Africa/Nairobi',
              lastLoginAt: null,
              createdAt: '2026-12-05T08:00:00.000Z',
            },
            accessToken: 'jwt-access-token',
            sessionId: 's-1',
          }),
        } as Response;
      }
      if (url.endsWith('/groups')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: 'g-1',
              name: 'Umoja Welfare',
              slug: 'umoja-welfare',
              description: 'Community group',
              category: 'Welfare',
              country: 'KE',
              currency: 'KES',
              contactEmail: null,
              contactPhone: null,
              registrationNumber: null,
              status: 'ACTIVE',
              createdAt: '2026-12-05T08:00:00.000Z',
              memberCount: 3,
              currentUserRole: { id: 'r-1', code: 'TREASURER', name: 'Treasurer' },
              permissions: ['VIEW_ACCOUNT', 'RECORD_TRANSACTION'],
            },
          ],
        } as Response;
      }
      if (url.endsWith('/users/me/invitations')) {
        return { ok: true, status: 200, json: async () => [] } as Response;
      }
      if (url.endsWith('/groups/g-1/accounts')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: 'acct-1',
              name: 'Harambee Fund',
              accountType: 'FUNDRAISING',
              currency: 'KES',
              status: 'ACTIVE',
            },
            {
              id: 'acct-2',
              name: 'Welfare Reserve',
              accountType: 'WELFARE_EMERGENCY',
              currency: 'KES',
              status: 'ACTIVE',
            },
          ],
        } as Response;
      }
      if (url.endsWith('/accounts/acct-1')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: 'acct-1',
            name: 'Harambee Fund',
            accountType: 'FUNDRAISING',
            currency: 'KES',
            status: 'ACTIVE',
            permissions: ['VIEW_ACCOUNT', 'RECORD_TRANSACTION'],
            currentUserRole: { id: 'r-1', code: 'TREASURER', name: 'Treasurer' },
          }),
        } as Response;
      }
      if (url.endsWith('/accounts/acct-1/ledger')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            recordedBalance: '15000.00',
            totalDebits: '15000.00',
            totalCredits: '15000.00',
            isBalanced: true,
            accounts: [],
          }),
        } as Response;
      }
      if (url.endsWith('/accounts/acct-1/transactions')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: 'tx-1',
              transactionNumber: 'TXN-001',
              transactionDate: '2026-12-05T10:00:00.000Z',
              category: 'CONTRIBUTION',
              description: 'Member harambee contribution',
              amount: '15000.0000',
              currency: 'KES',
              status: 'POSTED',
              recordedBy: { id: 'u-1', fullName: 'Amina Wanjiku' },
              journalEntries: [],
            },
          ],
        } as Response;
      }
      if (url.endsWith('/accounts/acct-2')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: 'acct-2',
            name: 'Welfare Reserve',
            accountType: 'WELFARE_EMERGENCY',
            currency: 'KES',
            status: 'ACTIVE',
            permissions: ['VIEW_ACCOUNT'],
            currentUserRole: { id: 'r-2', code: 'MEMBER', name: 'Member' },
          }),
        } as Response;
      }
      if (url.endsWith('/accounts/acct-2/ledger')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            recordedBalance: '3200.00',
            totalDebits: '3200.00',
            totalCredits: '3200.00',
            isBalanced: true,
            accounts: [],
          }),
        } as Response;
      }
      if (url.endsWith('/accounts/acct-2/transactions')) {
        return {
          ok: true,
          status: 200,
          json: async () => [
            {
              id: 'tx-2',
              transactionNumber: 'TXN-002',
              transactionDate: '2026-12-06T10:00:00.000Z',
              category: 'WELFARE_CONTRIBUTION',
              description: 'Monthly welfare deposit',
              amount: '3200.0000',
              currency: 'KES',
              status: 'POSTED',
              recordedBy: { id: 'u-1', fullName: 'Amina Wanjiku' },
              journalEntries: [],
            },
          ],
        } as Response;
      }
      return { ok: false, status: 404, json: async () => ({ error: 'Not found' }) } as Response;
    });

    render(
      <MemoryRouter initialEntries={['/transactions']}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('TXN-001')).toBeInTheDocument();
    });
    expect(screen.queryByText(/Scheduled for Phase 5/i)).not.toBeInTheDocument();
    expect(screen.getAllByText(/KES 15000\.00/i).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText(/Select financial account/i), {
      target: { value: 'acct-2' },
    });

    await waitFor(() => {
      expect(screen.getByText('TXN-002')).toBeInTheDocument();
    });
    expect(screen.getAllByText(/KES 3200\.00/i).length).toBeGreaterThan(0);
  });
});
