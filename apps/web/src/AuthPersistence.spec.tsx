import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { App } from './App';
import { AuthProvider, useAuth } from './context/AuthContext';
import { apiRequest, setAccessToken } from './services/apiClient';

function mockJsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

function SessionProbe() {
  const { user, initializing, logout } = useAuth();
  if (initializing) return <div>Initializing</div>;
  if (!user) return <div>LoggedOut</div>;
  return (
    <div>
      <span>Authenticated:{user.email}</span>
      <button type="button" onClick={() => void logout()}>
        SignOut
      </button>
    </div>
  );
}

describe('Auth Persistence Across StrictMode & Viewport Changes', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    setAccessToken(null);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('deduplicates bootstrap /auth/refresh under StrictMode and preserves session across viewport resizes', async () => {
    let refreshCallCount = 0;

    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        refreshCallCount += 1;
        return mockJsonResponse({
          accessToken: 'fresh-access-token',
          user: {
            id: 'u-1',
            email: 'amina@example.com',
            phone: null,
            fullName: 'Amina Wanjiku',
            status: 'ACTIVE',
            timezone: 'Africa/Nairobi',
            lastLoginAt: null,
            createdAt: '2026-01-01T00:00:00.000Z',
          },
        });
      }
      if (url.endsWith('/groups')) {
        return mockJsonResponse([]);
      }
      if (url.endsWith('/health')) {
      return mockJsonResponse({
        status: 'ok',
        service: 'pesa-plan-api',
        version: '1.0.0',
        database: 'connected',
        defaultCurrency: 'KES',
        timezone: 'Africa/Nairobi',
        timestamp: '2026-01-01T00:00:00.000Z',
      });
    }
    if (url.endsWith('/auth/logout')) {
        return mockJsonResponse({ success: true });
      }
      return mockJsonResponse({}, 404);
    }) as typeof fetch;

    render(
      <StrictMode>
        <MemoryRouter initialEntries={['/dashboard']}>
          <AuthProvider>
            <Routes>
              <Route path="/dashboard" element={<SessionProbe />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      </StrictMode>,
    );

    await waitFor(() => {
      expect(screen.getByText('Authenticated:amina@example.com')).toBeInTheDocument();
    });

    // StrictMode double-mounts AuthProvider in dev; single-flight refresh must prevent duplicate /auth/refresh
    expect(refreshCallCount).toBe(1);

    // Simulate repeated desktop <-> mobile viewport transitions
    for (const width of [375, 1024, 320, 1440, 390, 768]) {
      act(() => {
        Object.defineProperty(window, 'innerWidth', {
          writable: true,
          configurable: true,
          value: width,
        });
        window.dispatchEvent(new Event('resize'));
      });
      expect(screen.getByText('Authenticated:amina@example.com')).toBeInTheDocument();
    }

    expect(refreshCallCount).toBe(1);

    // Normal logout still works
    fireEvent.click(screen.getByRole('button', { name: 'SignOut' }));
    await waitFor(() => {
      expect(screen.getByText('LoggedOut')).toBeInTheDocument();
    });
  });

  it('deduplicates concurrent 401 refresh attempts in apiRequest', async () => {
    let refreshCallCount = 0;

    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const authHeader = new Headers(init?.headers).get('Authorization');

      if (url.endsWith('/auth/refresh')) {
        refreshCallCount += 1;
        return mockJsonResponse({
          accessToken: 'rotated-token-2',
          user: { id: 'u-1', email: 'amina@example.com' },
        });
      }

      if (authHeader !== 'Bearer rotated-token-2') {
        return mockJsonResponse({ message: 'Expired' }, 401);
      }

      return mockJsonResponse({ ok: true });
    }) as typeof fetch;

    setAccessToken('expired-token');

    const [a, b] = await Promise.all([
      apiRequest<{ ok: boolean }>('/users/me'),
      apiRequest<{ ok: boolean }>('/groups'),
    ]);

    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(refreshCallCount).toBe(1);
  });

function LocationDisplay() {
  const location = useLocation();
  return <div data-testid="current-path">{location.pathname}</div>;
}

function mockAuthenticatedFetch(extraHandler?: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  return jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (extraHandler) {
      const handled = await extraHandler(url, init);
      if (handled) return handled;
    }
    if (url.endsWith('/auth/refresh') || url.endsWith('/auth/login')) {
      return mockJsonResponse({
        accessToken: 'fresh-access-token',
        user: {
          id: 'u-1',
          email: 'amina@example.com',
          phone: null,
          fullName: 'Amina Wanjiku',
          status: 'ACTIVE',
          timezone: 'Africa/Nairobi',
          lastLoginAt: null,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      });
    }
    if (url.endsWith('/groups')) {
      return mockJsonResponse([]);
    }
    if (url.endsWith('/notifications/unread-count')) {
      return mockJsonResponse({ unreadCount: 0 });
    }
    if (url.includes('/notifications')) {
      return mockJsonResponse({ items: [], unreadCount: 0, total: 0 });
    }
    if (url.endsWith('/auth/sessions')) {
      return mockJsonResponse([]);
    }
    if (url.endsWith('/users/me/invitations')) {
      return mockJsonResponse([]);
    }
    if (url.endsWith('/health')) {
      return mockJsonResponse({
        status: 'ok',
        service: 'pesa-plan-api',
        version: '1.0.0',
        database: 'connected',
        defaultCurrency: 'KES',
        timezone: 'Africa/Nairobi',
        timestamp: '2026-01-01T00:00:00.000Z',
      });
    }
    if (url.endsWith('/auth/logout')) {
      return mockJsonResponse({ success: true });
    }
    return mockJsonResponse({});
  }) as typeof fetch;
}

  it('clears session when /auth/refresh rejects (genuinely expired session)', async () => {
    globalThis.fetch = jest.fn(async () => {
      return mockJsonResponse({ message: 'Refresh token has expired.' }, 401);
    }) as typeof fetch;

    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <AuthProvider>
          <SessionProbe />
        </AuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('LoggedOut')).toBeInTheDocument();
    });
  });

  it('waits for session restoration and preserves protected routes across reloads', async () => {
    const protectedRoutes = ['/dashboard', '/groups', '/accounts', '/transactions', '/reports', '/profile'];

    for (const route of protectedRoutes) {
      setAccessToken(null);
      let resolveRefresh!: (res: Response) => void;
      const refreshPromise = new Promise<Response>((resolve) => {
        resolveRefresh = resolve;
      });

      globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/auth/refresh')) {
          return refreshPromise;
        }
        if (url.endsWith('/groups')) return mockJsonResponse([]);
        if (url.endsWith('/notifications/unread-count')) return mockJsonResponse({ unreadCount: 0 });
        if (url.includes('/notifications')) return mockJsonResponse({ items: [], unreadCount: 0, total: 0 });
        if (url.endsWith('/health')) {
          return mockJsonResponse({
            status: 'ok',
            service: 'pesa-plan-api',
            version: '1.0.0',
            database: 'connected',
            defaultCurrency: 'KES',
            timezone: 'Africa/Nairobi',
            timestamp: '2026-01-01T00:00:00.000Z',
          });
        }
        if (url.endsWith('/auth/sessions')) return mockJsonResponse([]);
        if (url.endsWith('/users/me/invitations')) return mockJsonResponse([]);
        return mockJsonResponse({});
      }) as typeof fetch;

      const { unmount } = render(
        <MemoryRouter initialEntries={[route]}>
          <App />
          <LocationDisplay />
        </MemoryRouter>,
      );

      // Route guard must wait while restoration is in progress
      expect(screen.getByText(/Restoring session/i)).toBeInTheDocument();
      expect(screen.getByTestId('current-path')).toHaveTextContent(route);

      await act(async () => {
        resolveRefresh(
          mockJsonResponse({
            accessToken: 'restored-token',
            user: {
              id: 'u-1',
              email: 'amina@example.com',
              phone: null,
              fullName: 'Amina Wanjiku',
              status: 'ACTIVE',
              timezone: 'Africa/Nairobi',
              lastLoginAt: null,
              createdAt: '2026-01-01T00:00:00.000Z',
            },
          }),
        );
      });

      await waitFor(() => {
        expect(screen.queryByText(/Restoring session/i)).not.toBeInTheDocument();
      });
      expect(screen.getByTestId('current-path')).toHaveTextContent(route);
      expect(screen.getByRole('button', { name: 'Log Out' })).toBeInTheDocument();
      unmount();
    }
  });

  it('does not treat temporary network failure as invalid session and recovers on retry', async () => {
    let attempts = 0;
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        attempts += 1;
        if (attempts <= 2) {
          throw new TypeError('Failed to fetch');
        }
        return mockJsonResponse({
          accessToken: 'recovered-token',
          user: {
            id: 'u-1',
            email: 'amina@example.com',
            phone: null,
            fullName: 'Amina Wanjiku',
            status: 'ACTIVE',
            timezone: 'Africa/Nairobi',
            lastLoginAt: null,
            createdAt: '2026-01-01T00:00:00.000Z',
          },
        });
      }
      if (url.endsWith('/groups')) return mockJsonResponse([]);
      if (url.endsWith('/notifications/unread-count')) return mockJsonResponse({ unreadCount: 0 });
      return mockJsonResponse({});
    }) as typeof fetch;

    render(
      <MemoryRouter initialEntries={['/accounts']}>
        <App />
        <LocationDisplay />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/temporary network or server issue/i);
    });
    expect(screen.getByTestId('current-path')).toHaveTextContent('/accounts');

    fireEvent.click(screen.getByRole('button', { name: /Retry Session/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Log Out' })).toBeInTheDocument();
    });
    expect(screen.getByTestId('current-path')).toHaveTextContent('/accounts');
  });

  it('redirects unauthenticated users to /login and invalidates session on 401 refresh failure', async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        return mockJsonResponse({ message: 'Unauthorized' }, 401);
      }
      return mockJsonResponse({});
    }) as typeof fetch;

    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <App />
        <LocationDisplay />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('current-path')).toHaveTextContent('/login');
    });
  });

  it('preserves authenticated AppShell route and session across repeated desktop/mobile resizes', async () => {
    let refreshCallCount = 0;
    globalThis.fetch = mockAuthenticatedFetch((url) => {
      if (url.endsWith('/auth/refresh')) {
        refreshCallCount += 1;
      }
      return undefined as unknown as Response;
    });

    render(
      <MemoryRouter initialEntries={['/groups']}>
        <App />
        <LocationDisplay />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Log Out' })).toBeInTheDocument();
    });
    expect(screen.getByTestId('current-path')).toHaveTextContent('/groups');

    for (const width of [375, 1280, 320, 1024, 390, 1440]) {
      act(() => {
        Object.defineProperty(window, 'innerWidth', {
          writable: true,
          configurable: true,
          value: width,
        });
        window.dispatchEvent(new Event('resize'));
      });
      expect(screen.getByTestId('current-path')).toHaveTextContent('/groups');
      expect(screen.getByRole('button', { name: 'Log Out' })).toBeInTheDocument();
    }

    expect(refreshCallCount).toBe(1);
  });
});
