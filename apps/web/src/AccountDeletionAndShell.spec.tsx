import fs from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AppShell } from './layouts/AppShell';
import { ProfilePage } from './pages/ProfilePage';
import { authApi, notificationsApi, usersApi } from './services/apiClient';

jest.mock('./context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'user-1',
      email: 'amina@example.com',
      phone: '+254712345678',
      fullName: 'Amina Wanjiku',
      status: 'ACTIVE',
      timezone: 'Africa/Nairobi',
      lastLoginAt: null,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
    groups: [
      {
        id: 'grp-1',
        name: 'Harambee Chama',
        slug: 'harambee-chama',
        description: null,
        category: null,
        country: 'KE',
        currency: 'KES',
        contactEmail: null,
        contactPhone: null,
        registrationNumber: null,
        status: 'ACTIVE',
        createdAt: '2026-01-01T00:00:00.000Z',
        memberCount: 5,
        currentUserRole: { id: 'role-1', code: 'MEMBER', name: 'Member' },
        permissions: [],
      },
    ],
    activeGroup: {
      id: 'grp-1',
      name: 'Harambee Chama',
      slug: 'harambee-chama',
      description: null,
      category: null,
      country: 'KE',
      currency: 'KES',
      contactEmail: null,
      contactPhone: null,
      registrationNumber: null,
      status: 'ACTIVE',
      createdAt: '2026-01-01T00:00:00.000Z',
      memberCount: 5,
      currentUserRole: { id: 'role-1', code: 'MEMBER', name: 'Member' },
      permissions: [],
    },
    switchGroup: jest.fn(),
    refreshUser: jest.fn(),
    logout: jest.fn(),
    logoutAll: jest.fn(),
  }),
}));

describe('AppShell & Account Deletion Workflows', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(notificationsApi, 'getUnreadCount').mockResolvedValue({ unreadCount: 2 });
    jest.spyOn(authApi, 'listSessions').mockResolvedValue([]);
  });

  it('renders a single header, accessible mobile drawer, and consistent authenticated footer', async () => {
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route
            path="/dashboard"
            element={
              <AppShell>
                <div>Dashboard Content</div>
              </AppShell>
            }
          />
          <Route
            path="/groups"
            element={
              <AppShell>
                <div>Groups Content</div>
              </AppShell>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    // Only one <header> banner in the authenticated shell
    expect(screen.getAllByRole('banner')).toHaveLength(1);

    const toggleBtn = screen.getByRole('button', { name: /Open navigation menu/i });
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(toggleBtn);
    const sidebar = screen.getByRole('complementary', { name: /Primary navigation/i });
    expect(sidebar).toHaveClass('is-open');
    expect(
      within(sidebar).getByRole('button', { name: /Close navigation menu/i }),
    ).toBeInTheDocument();

    // Selecting a route closes the mobile drawer
    fireEvent.click(within(sidebar).getByRole('link', { name: /My Groups/i }));
    await waitFor(() => {
      expect(screen.getByText('Groups Content')).toBeInTheDocument();
    });
    expect(screen.getByRole('complementary', { name: /Primary navigation/i })).not.toHaveClass(
      'is-open',
    );

    // Authenticated footer links to existing legal and contact routes
    const footer = screen.getByRole('contentinfo', { name: /Application footer/i });
    expect(within(footer).getByText('© 2026 Pesa-plan')).toBeInTheDocument();
    expect(within(footer).getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute(
      'href',
      '/privacy-policy',
    );
    expect(within(footer).getByRole('link', { name: 'Terms of Service' })).toHaveAttribute(
      'href',
      '/terms',
    );
    expect(within(footer).getByRole('link', { name: 'Help / Contact' })).toHaveAttribute(
      'href',
      '/contact',
    );
  });

  it('positions mobile menu button on the right, anchors drawer to the left, and handles backdrop/Escape/scroll-lock', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route
            path="/dashboard"
            element={
              <AppShell>
                <div>Dashboard Content</div>
              </AppShell>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    // Header ordering: brand mark and title come before the right-aligned Menu toggle button
    const headingRow = container.querySelector('.topbar-heading-row');
    expect(headingRow).not.toBeNull();
    const children = Array.from(headingRow!.children);
    const brandIndex = children.findIndex((el) => el.classList.contains('topbar-brand-mark'));
    const titleIndex = children.findIndex((el) => el.classList.contains('topbar-title-wrap'));
    const toggleIndex = children.findIndex((el) => el.classList.contains('mobile-nav-toggle'));
    expect(brandIndex).toBeGreaterThanOrEqual(0);
    expect(titleIndex).toBeGreaterThan(brandIndex);
    expect(toggleIndex).toBeGreaterThan(titleIndex);

    // Verify CSS rules for asymmetric mobile layout (right-aligned toggle, left-anchored drawer sliding L->R)
    const css = fs.readFileSync(path.resolve(__dirname, 'styles/global.css'), 'utf8');
    expect(css).toMatch(/\.sidebar\s*\{[^}]*left:\s*0;[^}]*right:\s*auto;[^}]*transform:\s*translateX\(-100%\)/s);
    expect(css).toMatch(/\.sidebar\.is-open\s*\{[^}]*transform:\s*translateX\(0\)/s);
    expect(css).toMatch(/\.mobile-nav-toggle\s*\{[^}]*margin-left:\s*auto/s);
    expect(css).toMatch(/\.nav-link\s*\{[^}]*text-align:\s*left/s);

    const toggleBtn = screen.getByRole('button', { name: /Open navigation menu/i });
    const sidebar = screen.getByRole('complementary', { name: /Primary navigation/i });

    // Open drawer -> locks body scroll
    fireEvent.click(toggleBtn);
    expect(sidebar).toHaveClass('is-open');
    expect(document.body.style.overflow).toBe('hidden');

    // Backdrop click closes drawer and restores body scroll
    const backdrop = container.querySelector('.mobile-nav-backdrop');
    expect(backdrop).not.toBeNull();
    fireEvent.click(backdrop!);
    expect(sidebar).not.toHaveClass('is-open');
    expect(document.body.style.overflow).toBe('');

    // Re-open and close with Escape key
    fireEvent.click(screen.getByRole('button', { name: /Open navigation menu/i }));
    expect(sidebar).toHaveClass('is-open');
    expect(document.body.style.overflow).toBe('hidden');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(sidebar).not.toHaveClass('is-open');
    expect(document.body.style.overflow).toBe('');

    // Re-open and close with sidebar close button
    fireEvent.click(screen.getByRole('button', { name: /Open navigation menu/i }));
    fireEvent.click(within(sidebar).getByRole('button', { name: /Close navigation menu/i }));
    expect(sidebar).not.toHaveClass('is-open');
    expect(document.body.style.overflow).toBe('');
  });

  it('requires disclaimer, password, and explicit confirmation, then supports cancellation', async () => {
    const scheduledDate = '2027-03-11T09:00:00.000Z';
    const requestSpy = jest.spyOn(usersApi, 'requestDeletion').mockResolvedValue({
      status: 'PENDING_DELETION',
      deletionRequestedAt: '2026-12-11T09:00:00.000Z',
      deletionScheduledFor: scheduledDate,
      cancellationDeadline: scheduledDate,
      gracePeriodDays: 90,
      message: 'Scheduled for deletion.',
    });
    const cancelSpy = jest.spyOn(usersApi, 'cancelDeletion').mockResolvedValue({
      cancelled: true,
      status: 'ACTIVE',
      deletionCancelledAt: '2026-12-11T10:00:00.000Z',
      message: 'Account deletion request cancelled. Please sign in again to continue.',
    });

    render(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>,
    );

    // Prominent 90-day grace period & retention disclaimer
    expect(
      screen.getByText(/Deleting your account will disable your access to Pesa-plan/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Financial ledger entries, audit trails and records that must be retained/i),
    ).toBeInTheDocument();

    const deletionRegion = screen.getByRole('region', { name: /Account Deletion/i });

    // Multi-step: reveal confirmation form
    fireEvent.click(within(deletionRegion).getByRole('button', { name: /Request Account Deletion/i }));

    const pwdInput = within(deletionRegion).getByLabelText(/Current password/i);
    const confirmInput = within(deletionRegion).getByLabelText(/Type.*DELETE MY ACCOUNT.*to confirm/i);
    const ackCheckbox = within(deletionRegion).getByRole('checkbox');

    fireEvent.change(pwdInput, { target: { value: 'SecretPass123!' } });
    fireEvent.change(confirmInput, { target: { value: 'DELETE MY ACCOUNT' } });
    fireEvent.click(ackCheckbox);

    fireEvent.click(within(deletionRegion).getByRole('button', { name: /Confirm Account Deletion/i }));

    await waitFor(() => {
      expect(requestSpy).toHaveBeenCalledWith({
        currentPassword: 'SecretPass123!',
        confirmationText: 'DELETE MY ACCOUNT',
      });
    });

    expect(screen.getByText(/Account access disabled — Deletion scheduled/i)).toBeInTheDocument();
    expect(screen.getByText(/Scheduled Deletion Date/i)).toBeInTheDocument();
    expect(screen.getByText(/Cancellation Deadline/i)).toBeInTheDocument();

    // Cancel deletion during grace period
    fireEvent.change(screen.getByLabelText(/Account password/i), {
      target: { value: 'SecretPass123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Cancel Deletion Request/i }));

    await waitFor(() => {
      expect(cancelSpy).toHaveBeenCalledWith({
        email: 'amina@example.com',
        password: 'SecretPass123!',
      });
    });

    expect(
      screen.getByText(/Account deletion request cancelled\. Please sign in again/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Sign in again/i })).toHaveAttribute('href', '/login');
  });

  it('displays server error when deletion request is blocked (e.g. sole group owner)', async () => {
    jest
      .spyOn(usersApi, 'requestDeletion')
      .mockRejectedValue(
        new Error(
          'Cannot request account deletion while you are the sole owner of: Harambee Chama.',
        ),
      );

    render(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>,
    );

    const deletionRegion = screen.getByRole('region', { name: /Account Deletion/i });
    fireEvent.click(within(deletionRegion).getByRole('button', { name: /Request Account Deletion/i }));
    fireEvent.change(within(deletionRegion).getByLabelText(/Current password/i), {
      target: { value: 'SecretPass123!' },
    });
    fireEvent.change(within(deletionRegion).getByLabelText(/Type.*DELETE MY ACCOUNT.*to confirm/i), {
      target: { value: 'DELETE MY ACCOUNT' },
    });
    fireEvent.click(within(deletionRegion).getByRole('checkbox'));
    fireEvent.click(within(deletionRegion).getByRole('button', { name: /Confirm Account Deletion/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/sole owner of: Harambee Chama/i),
      ).toBeInTheDocument();
    });
  });
});
