import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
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
});
