import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import App from './App';

function mockUnauthenticatedFetch() {
  globalThis.fetch = jest.fn().mockResolvedValue({
    ok: false,
    status: 401,
    json: async () => ({ error: 'Refresh token is missing.' }),
  } as Response);
}

function mockAuthenticatedFetch() {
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
      return { ok: true, status: 200, json: async () => [] } as Response;
    }
    if (url.endsWith('/users/me/invitations')) {
      return { ok: true, status: 200, json: async () => [] } as Response;
    }
    if (url.endsWith('/notifications?limit=5')) {
      return { ok: true, status: 200, json: async () => ({ items: [], unreadCount: 0 }) } as Response;
    }
    if (url.endsWith('/notifications/unread-count')) {
      return { ok: true, status: 200, json: async () => ({ unreadCount: 0 }) } as Response;
    }
    return { ok: false, status: 404, json: async () => ({ error: 'Not found' }) } as Response;
  });
}

describe('Pesa-plan Public Website & Route Protection', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('renders the concise homepage at / with two FAQ questions and Read More links', async () => {
    mockUnauthenticatedFetch();

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole('heading', {
        name: /Bring clarity and accountability to group finances\./i,
      }),
    ).toBeInTheDocument();

    expect(screen.getByText(/Illustrative Preview/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Read how Pesa-plan works/i })).toHaveAttribute(
      'href',
      '/how-it-works',
    );
    expect(screen.getByRole('link', { name: /Explore all features in detail/i })).toHaveAttribute(
      'href',
      '/features',
    );
    expect(
      screen.getByRole('link', { name: /View all frequently asked questions/i }),
    ).toHaveAttribute('href', '/faq');

    // Only two FAQ items on homepage
    expect(screen.getByRole('button', { name: /What does Pesa-plan do\?/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Who can use Pesa-plan\?/i })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /How are loans and repayments handled\?/i }),
    ).not.toBeInTheDocument();

    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalled();
    });
  });

  it('enforces header and footer link placement (Contact in footer only, no auth links in footer)', async () => {
    mockUnauthenticatedFetch();

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );

    const headerNav = screen.getByRole('navigation', { name: /Public navigation/i });
    expect(within(headerNav).getByRole('link', { name: /^Home$/i })).toHaveAttribute('href', '/');
    expect(within(headerNav).getByRole('link', { name: /^About$/i })).toHaveAttribute(
      'href',
      '/about',
    );
    expect(within(headerNav).getByRole('link', { name: /^Features$/i })).toHaveAttribute(
      'href',
      '/features',
    );
    expect(within(headerNav).getByRole('link', { name: /^How it works$/i })).toHaveAttribute(
      'href',
      '/how-it-works',
    );
    expect(within(headerNav).getByRole('link', { name: /^FAQ$/i })).toHaveAttribute('href', '/faq');
    expect(within(headerNav).queryByRole('link', { name: /Contact/i })).not.toBeInTheDocument();

    const footer = screen.getByRole('contentinfo');
    expect(within(footer).getByRole('heading', { name: /^Platform$/i })).toBeInTheDocument();
    expect(
      within(footer).getByRole('heading', { name: /^Governance & Accountability$/i }),
    ).toBeInTheDocument();
    expect(within(footer).getByRole('heading', { name: /^Support & Legal$/i })).toBeInTheDocument();

    // Governance items must remain non-clickable informational text
    expect(within(footer).getByText(/^Non-custodial record keeping$/i).closest('a')).toBeNull();
    expect(within(footer).getByText(/^Double-entry accounting$/i).closest('a')).toBeNull();
    expect(within(footer).getByText(/^Role-based permissions$/i).closest('a')).toBeNull();
    expect(within(footer).getByText(/^Immutable audit trails$/i).closest('a')).toBeNull();

    expect(within(footer).getByRole('link', { name: /^Contact$/i })).toHaveAttribute(
      'href',
      '/contact',
    );
    expect(within(footer).getByRole('link', { name: /^Privacy Policy$/i })).toHaveAttribute(
      'href',
      '/privacy-policy',
    );
    expect(within(footer).getByRole('link', { name: /^Terms$/i })).toHaveAttribute('href', '/terms');
    expect(within(footer).queryByRole('link', { name: /Sign in/i })).not.toBeInTheDocument();
    expect(within(footer).queryByRole('link', { name: /Create account/i })).not.toBeInTheDocument();
    expect(within(footer).getByText(/© 2026 Pesa-plan\./i)).toBeInTheDocument();

    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalled();
    });
  });

  it('navigates across public routes including /how-it-works, /about, /features, /faq, /privacy-policy, /terms', async () => {
    mockUnauthenticatedFetch();

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );

    fireEvent.click(
      within(screen.getByRole('navigation', { name: /Public navigation/i })).getByRole('link', {
        name: /^How it works$/i,
      }),
    );
    expect(
      screen.getByRole('heading', {
        name: /From group setup to reconciled financial records/i,
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      within(screen.getByRole('navigation', { name: /Public navigation/i })).getByRole('link', {
        name: /^About$/i,
      }),
    );
    expect(
      screen.getByRole('heading', {
        name: /Accountable financial record keeping for organised collectives/i,
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      within(screen.getByRole('navigation', { name: /Public navigation/i })).getByRole('link', {
        name: /^Features$/i,
      }),
    );
    expect(
      screen.getByRole('heading', {
        name: /Implemented financial workflows for organised collectives/i,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /Investment pool management/i }),
    ).toBeInTheDocument();

    fireEvent.click(
      within(screen.getByRole('navigation', { name: /Public navigation/i })).getByRole('link', {
        name: /^FAQ$/i,
      }),
    );
    expect(
      screen.getByRole('heading', { name: /How Pesa-plan works in practice/i }),
    ).toBeInTheDocument();

    fireEvent.click(
      within(screen.getByRole('contentinfo')).getByRole('link', { name: /^Privacy Policy$/i }),
    );
    expect(screen.getByRole('heading', { name: /^Privacy Policy$/i })).toBeInTheDocument();
    expect(screen.queryByText(/Draft notice/i)).not.toBeInTheDocument();

    fireEvent.click(
      within(screen.getByRole('contentinfo')).getByRole('link', { name: /^Terms$/i }),
    );
    expect(screen.getByRole('heading', { name: /^Terms of Service$/i })).toBeInTheDocument();
    expect(screen.queryByText(/Draft notice/i)).not.toBeInTheDocument();

    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalled();
    });
  });

  it('validates and submits contact enquiries to the backend and handles errors safely', async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        return {
          ok: false,
          status: 401,
          json: async () => ({ error: 'Refresh token is missing.' }),
        } as Response;
      }
      if (url.endsWith('/contact') && init?.method === 'POST') {
        return {
          ok: true,
          status: 201,
          json: async () => ({
            id: 'contact-1',
            status: 'NEW',
            createdAt: '2026-12-10T11:30:00.000Z',
            message:
              'Thank you for contacting Pesa-plan. Your message has been received successfully. Our team will review your enquiry and get back to you if a response is required.',
          }),
        } as Response;
      }
      return { ok: false, status: 404, json: async () => ({ error: 'Not found' }) } as Response;
    });

    render(
      <MemoryRouter initialEntries={['/contact']}>
        <App />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole('heading', { name: /Get in touch with the Pesa-plan team/i }),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('main')).getByRole('link', { name: /^Privacy Policy$/i }),
    ).toHaveAttribute('href', '/privacy-policy');

    fireEvent.click(screen.getByRole('button', { name: /^Send enquiry$/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Please enter your full name/i);

    fireEvent.change(screen.getByLabelText(/Full name/i), { target: { value: 'Amina Wanjiku' } });
    fireEvent.change(screen.getByLabelText(/Email address/i), { target: { value: 'invalid-email' } });
    fireEvent.click(screen.getByRole('button', { name: /^Send enquiry$/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/valid email address/i);

    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: 'amina@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/Subject/i), {
      target: { value: 'Group setup enquiry' },
    });
    fireEvent.change(screen.getByLabelText(/Message/i), {
      target: { value: 'We would like to learn more about setting up our chama.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Send enquiry$/i }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        /Thank you for contacting Pesa-plan\. Your message has been received successfully\./i,
      );
    });

    // Simulate backend failure and confirm entered fields are preserved
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: 'Internal server error' }),
    } as Response);

    fireEvent.change(screen.getByLabelText(/Full name/i), { target: { value: 'John Kamau' } });
    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: 'john@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/Subject/i), { target: { value: 'Retry test' } });
    fireEvent.change(screen.getByLabelText(/Message/i), {
      target: { value: 'Testing error handling on backend failure.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Send enquiry$/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        /We could not submit your message at this time\. Please try again shortly\./i,
      );
    });
    expect((screen.getByLabelText(/Full name/i) as HTMLInputElement).value).toBe('John Kamau');
  });

  it('integrates shared header and footer on /login and /register and validates Terms acceptance', async () => {
    mockUnauthenticatedFetch();

    render(
      <MemoryRouter initialEntries={['/register']}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /Create your Pesa-plan account/i }),
      ).toBeInTheDocument();
    });

    expect(screen.getByRole('navigation', { name: /Public navigation/i })).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Full name/i), { target: { value: 'Amina Wanjiku' } });
    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: 'amina@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/Password \(min 8 characters\)/i), {
      target: { value: 'StrongPass123!' },
    });
    fireEvent.change(screen.getByLabelText(/Confirm password/i), {
      target: { value: 'StrongPass123!' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Create Account/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      /Please accept the Terms of Service and Privacy Policy/i,
    );
  });

  it('toggles the mobile navigation drawer on public pages', async () => {
    mockUnauthenticatedFetch();

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );

    const toggleBtn = screen.getByRole('button', { name: /Open navigation menu/i });
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(toggleBtn);
    expect(screen.getByRole('button', { name: /Close navigation menu/i })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByRole('navigation', { name: /Mobile navigation/i })).toBeInTheDocument();

    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalled();
    });
  });

  it.each(['/dashboard', '/groups', '/transactions', '/reports'])(
    'redirects unauthenticated visitors on %s to /login',
    async (protectedPath) => {
      mockUnauthenticatedFetch();

      render(
        <MemoryRouter initialEntries={[protectedPath]}>
          <App />
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByRole('heading', { name: /Sign in to Pesa-plan/i })).toBeInTheDocument();
      });
    },
  );

  it('shows Go to Dashboard on / and redirects /login to /dashboard when authenticated', async () => {
    mockAuthenticatedFetch();

    const { unmount } = render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /Go to Dashboard/i })).toHaveAttribute(
        'href',
        '/dashboard',
      );
    });

    unmount();

    render(
      <MemoryRouter initialEntries={['/login']}>
        <App />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Welcome back, Amina Wanjiku/i)).toBeInTheDocument();
    });
  });
});
