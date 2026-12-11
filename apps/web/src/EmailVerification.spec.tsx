import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { LoginPage } from './pages/LoginPage';
import { ProfilePage } from './pages/ProfilePage';
import { RegisterPage } from './pages/RegisterPage';
import { VerifyEmailPage } from './pages/VerifyEmailPage';
import { ApiError, authApi } from './services/apiClient';

const mockLogin = jest.fn();
const mockRegister = jest.fn();
const mockRefreshUser = jest.fn();
const mockLogoutAll = jest.fn();

jest.mock('./context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'user-1',
      email: 'amina@example.com',
      phone: null,
      fullName: 'Amina Wanjiku',
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: '2026-12-10T00:00:00Z',
      timezone: 'Africa/Nairobi',
      lastLoginAt: null,
      createdAt: '2026-12-01T00:00:00Z',
    },
    login: mockLogin,
    register: mockRegister,
    refreshUser: mockRefreshUser,
    logoutAll: mockLogoutAll,
  }),
}));

describe('Email Verification & Profile Email Change UX', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('redirects RegisterPage to /verify-email without creating a session', async () => {
    mockRegister.mockResolvedValue({
      requiresEmailVerification: true,
      email: 'amina@example.com',
      message: 'Check your inbox for the 6-digit code.',
    });

    render(
      <MemoryRouter initialEntries={['/register']}>
        <Routes>
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
        </Routes>
      </MemoryRouter>,
    );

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
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Create Account/i }));

    await waitFor(() => {
      expect(screen.getByText(/Verify your email address/i)).toBeInTheDocument();
    });
    expect(screen.getByDisplayValue('amina@example.com')).toBeInTheDocument();
  });

  it('verifies email OTP and supports resending on VerifyEmailPage', async () => {
    const verifySpy = jest
      .spyOn(authApi, 'verifyEmail')
      .mockResolvedValue({ verified: true, message: 'Email verified successfully. You can now sign in.' });
    const resendSpy = jest
      .spyOn(authApi, 'resendVerification')
      .mockResolvedValue({ message: 'A new code has been sent.' });

    render(
      <MemoryRouter initialEntries={['/verify-email?email=amina@example.com']}>
        <Routes>
          <Route path="/verify-email" element={<VerifyEmailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: /Resend verification code/i }));
    await waitFor(() => {
      expect(resendSpy).toHaveBeenCalledWith({ email: 'amina@example.com' });
    });

    fireEvent.change(screen.getByLabelText(/6-digit verification code/i), {
      target: { value: '482910' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Verify Email$/i }));

    await waitFor(() => {
      expect(verifySpy).toHaveBeenCalledWith({ email: 'amina@example.com', code: '482910' });
      expect(screen.getByText(/Email verified successfully/i)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /Continue to Sign In/i })).toBeInTheDocument();
    });

    verifySpy.mockRestore();
    resendSpy.mockRestore();
  });

  it('prompts unverified users on LoginPage with verification link and resend action', async () => {
    mockLogin.mockRejectedValue(
      new ApiError(
        403,
        'Please verify your email address before signing in.',
        'EMAIL_NOT_VERIFIED',
        true,
        'unverified@example.com',
      ),
    );
    const resendSpy = jest
      .spyOn(authApi, 'resendVerification')
      .mockResolvedValue({ message: 'Verification code sent.' });

    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: 'unverified@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/^Password$/i), {
      target: { value: 'StrongPass123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Sign In/i }));

    await waitFor(() => {
      expect(screen.getByText(/Please verify your email address before signing in/i)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /Enter verification code/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Resend verification code/i }));
    await waitFor(() => {
      expect(resendSpy).toHaveBeenCalledWith({ email: 'unverified@example.com' });
    });

    resendSpy.mockRestore();
  });

  it('displays verified badge and email change verification flow on ProfilePage without TOTP controls', async () => {
    const listSessionsSpy = jest.spyOn(authApi, 'listSessions').mockResolvedValue([]);
    const reqChangeSpy = jest.spyOn(authApi, 'requestEmailChange').mockResolvedValue({
      pendingEmail: 'amina.new@example.com',
      message: 'A 6-digit verification code has been sent to your new email address.',
    });
    const confirmChangeSpy = jest.spyOn(authApi, 'confirmEmailChange').mockResolvedValue({
      user: {
        id: 'user-1',
        email: 'amina.new@example.com',
        phone: null,
        fullName: 'Amina Wanjiku',
        status: 'ACTIVE',
        emailVerified: true,
        emailVerifiedAt: '2026-12-11T00:00:00Z',
        timezone: 'Africa/Nairobi',
        lastLoginAt: null,
        createdAt: '2026-12-01T00:00:00Z',
      },
      message: 'Email address updated and verified successfully.',
    });

    render(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.queryByText(/Loading sessions/i)).not.toBeInTheDocument();
    });

    expect(screen.getByText('Verified')).toBeInTheDocument();
    expect(screen.queryByText(/Authenticator/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/QR code/i)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/New email address/i), {
      target: { value: 'amina.new@example.com' },
    });
    fireEvent.change(screen.getAllByLabelText(/^Current password$/i)[0], {
      target: { value: 'StrongPass123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send Verification Code/i }));

    await waitFor(() => {
      expect(reqChangeSpy).toHaveBeenCalledWith({
        newEmail: 'amina.new@example.com',
        currentPassword: 'StrongPass123!',
      });
      expect(screen.getByLabelText(/Verification code/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Verification code/i), {
      target: { value: '654321' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirm Email Change/i }));

    await waitFor(() => {
      expect(confirmChangeSpy).toHaveBeenCalledWith({
        newEmail: 'amina.new@example.com',
        code: '654321',
      });
      expect(mockRefreshUser).toHaveBeenCalled();
    });

    listSessionsSpy.mockRestore();
    reqChangeSpy.mockRestore();
    confirmChangeSpy.mockRestore();
  });

  it('provides Forgot password? link on LoginPage and completes OTP password recovery flow', async () => {
    const forgotSpy = jest
      .spyOn(authApi, 'forgotPassword')
      .mockResolvedValue({ message: 'If an active account matches that email, a 6-digit password reset code has been sent.' });
    const resetSpy = jest
      .spyOn(authApi, 'resetPassword')
      .mockResolvedValue({ message: 'Password has been reset successfully. Please sign in with your new password.' });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const forgotLink = screen.getByRole('link', { name: /Forgot password\?/i });
    expect(forgotLink).toBeInTheDocument();
    fireEvent.click(forgotLink);

    await waitFor(() => {
      expect(screen.getByText(/Reset your password/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Registered email address/i), {
      target: { value: 'amina@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send Reset Code/i }));

    await waitFor(() => {
      expect(forgotSpy).toHaveBeenCalledWith({ email: 'amina@example.com' });
      expect(screen.getByLabelText(/6-digit reset code/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/6-digit reset code/i), {
      target: { value: '739104' },
    });
    fireEvent.change(screen.getByLabelText(/New password \(min 8 characters\)/i), {
      target: { value: 'NewStrongPass123!' },
    });
    fireEvent.change(screen.getByLabelText(/Confirm new password/i), {
      target: { value: 'NewStrongPass123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Reset Password$/i }));

    await waitFor(() => {
      expect(resetSpy).toHaveBeenCalledWith({
        email: 'amina@example.com',
        code: '739104',
        newPassword: 'NewStrongPass123!',
      });
      expect(screen.getByText(/Password has been reset successfully/i)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /Continue to Sign In/i })).toBeInTheDocument();
    });

    forgotSpy.mockRestore();
    resetSpy.mockRestore();
  });
});
