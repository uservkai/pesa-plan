import crypto from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { EmailVerificationPurpose, UserStatus } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { AuditService } from '../audit/audit.service';
import { MailService } from '../mail/mail.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  let service: AuthService;
  let prisma: {
    user: { findUnique: jest.Mock; create: jest.Mock; update: jest.Mock };
    userSession: { findUnique: jest.Mock; create: jest.Mock; update: jest.Mock; updateMany: jest.Mock };
    passwordResetToken: { create: jest.Mock; findUnique: jest.Mock; update: jest.Mock };
    emailVerificationToken: {
      create: jest.Mock;
      findFirst: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
    };
    $transaction: jest.Mock;
  };
  let jwtService: { signAsync: jest.Mock };
  let auditService: { log: jest.Mock };
  let mailService: {
    sendEmailVerificationOtp: jest.Mock;
    sendPasswordResetOtp: jest.Mock;
  };
  let notificationsService: { create: jest.Mock };
  let configValues: Record<string, unknown>;

  function createServiceWithConfig(overrides: Record<string, unknown> = {}) {
    configValues = {
      nodeEnv: 'development',
      timezone: 'Africa/Nairobi',
      'jwt.accessSecret': 'test-access-secret',
      'jwt.accessExpiresIn': '15m',
      'jwt.refreshExpiresIn': '7d',
      'emailVerification.otpTtlMinutes': 15,
      'emailVerification.resendCooldownSeconds': 60,
      'emailVerification.maxAttempts': 5,
      'auth.allowDevDemoBypass': false,
      'auth.devDemoEmails': [],
      ...overrides,
    };

    const configService = {
      get: jest.fn((key: string, defaultVal?: unknown) => configValues[key] ?? defaultVal),
    } as unknown as ConfigService;

    return new AuthService(
      prisma as unknown as PrismaService,
      jwtService as unknown as JwtService,
      configService,
      auditService as unknown as AuditService,
      mailService as unknown as MailService,
      notificationsService as unknown as NotificationsService,
    );
  }

  beforeEach(() => {
    prisma = {
      user: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      userSession: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      passwordResetToken: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      emailVerificationToken: {
        create: jest.fn().mockResolvedValue({ id: 'evt-1' }),
        findFirst: jest.fn(),
        update: jest.fn().mockResolvedValue({ id: 'evt-1' }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma)),
    };

    jwtService = {
      signAsync: jest.fn().mockResolvedValue('signed.jwt.access.token'),
    };

    auditService = {
      log: jest.fn().mockResolvedValue(undefined),
    };

    mailService = {
      sendEmailVerificationOtp: jest.fn().mockResolvedValue({
        delivered: false,
        mode: 'mock',
        messageId: 'mock-1',
      }),
      sendPasswordResetOtp: jest.fn().mockResolvedValue({
        delivered: false,
        mode: 'mock',
        messageId: 'mock-2',
      }),
    };

    notificationsService = {
      create: jest.fn().mockResolvedValue({ id: 'notif-1' }),
    };

    service = createServiceWithConfig();
  });

  function hashOtp(purpose: EmailVerificationPurpose, email: string, otp: string): string {
    return crypto
      .createHash('sha256')
      .update(`${purpose}:${email.trim().toLowerCase()}:${otp}`)
      .digest('hex');
  }

  it('registers a user without issuing a session, stores hashed OTP, and sends verification email', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockImplementation(
      async ({ data }: { data: Record<string, any> }) => ({
        id: 'user-1',
        email: data.email,
        phone: data.phone,
        fullName: data.fullName,
        passwordHash: data.passwordHash,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: null,
        timezone: data.timezone,
        lastLoginAt: null,
        createdAt: new Date(),
      }),
    );

    const result = await service.register(
      {
        fullName: 'Amina Wanjiku',
        email: 'Amina@Example.com',
        password: 'StrongPassword123!',
      },
      { ipAddress: '127.0.0.1' },
    );

    expect(result.requiresEmailVerification).toBe(true);
    expect(result.email).toBe('amina@example.com');
    expect((result as unknown as Record<string, unknown>).accessToken).toBeUndefined();
    expect(prisma.userSession.create).not.toHaveBeenCalled();

    const createdUserData = prisma.user.create.mock.calls[0][0].data;
    expect(createdUserData.emailVerifiedAt).toBeNull();
    expect(await bcrypt.compare('StrongPassword123!', createdUserData.passwordHash)).toBe(true);

    expect(mailService.sendEmailVerificationOtp).toHaveBeenCalledTimes(1);
    const mailCall = mailService.sendEmailVerificationOtp.mock.calls[0][0];
    expect(mailCall.to).toBe('amina@example.com');
    expect(mailCall.otp).toMatch(/^\d{6}$/);
    expect(mailCall.purpose).toBe('REGISTRATION');

    const storedTokenData = prisma.emailVerificationToken.create.mock.calls[0][0].data;
    expect(storedTokenData.tokenHash).not.toBe(mailCall.otp);
    expect(storedTokenData.tokenHash).toBe(
      hashOtp(EmailVerificationPurpose.REGISTRATION, 'amina@example.com', mailCall.otp),
    );
  });

  it('avoids email enumeration on registration when email already exists', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-existing',
      email: 'amina@example.com',
      fullName: 'Amina',
      status: UserStatus.ACTIVE,
      deletedAt: null,
      emailVerifiedAt: new Date(),
    });

    const result = await service.register(
      {
        fullName: 'Amina Wanjiku',
        email: 'amina@example.com',
        password: 'StrongPassword123!',
      },
      {},
    );

    expect(result.requiresEmailVerification).toBe(true);
    expect(prisma.user.create).not.toHaveBeenCalled();
    expect(mailService.sendEmailVerificationOtp).not.toHaveBeenCalled();
  });

  it('verifies valid OTP, persists emailVerifiedAt, marks token used, and creates notification', async () => {
    const otp = '482910';
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'amina@example.com',
      status: UserStatus.ACTIVE,
      deletedAt: null,
      emailVerifiedAt: null,
    });
    prisma.emailVerificationToken.findFirst.mockResolvedValue({
      id: 'evt-1',
      userId: 'user-1',
      targetEmail: 'amina@example.com',
      purpose: EmailVerificationPurpose.REGISTRATION,
      tokenHash: hashOtp(EmailVerificationPurpose.REGISTRATION, 'amina@example.com', otp),
      attempts: 0,
      maxAttempts: 5,
      expiresAt: new Date(Date.now() + 10 * 60_000),
      usedAt: null,
      invalidatedAt: null,
    });

    const result = await service.verifyEmail(
      { email: 'amina@example.com', code: otp },
      { ipAddress: '127.0.0.1' },
    );

    expect(result.verified).toBe(true);
    expect(prisma.emailVerificationToken.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'evt-1' },
        data: { usedAt: expect.any(Date) },
      }),
    );
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'user-1' },
        data: { emailVerifiedAt: expect.any(Date) },
      }),
    );
    expect(notificationsService.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        type: 'EMAIL_VERIFIED',
      }),
      prisma,
    );
  });

  it('rejects invalid, expired, and already-used verification tokens', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'amina@example.com',
      status: UserStatus.ACTIVE,
      deletedAt: null,
      emailVerifiedAt: null,
    });

    // Invalid OTP increments attempts
    prisma.emailVerificationToken.findFirst.mockResolvedValueOnce({
      id: 'evt-1',
      tokenHash: hashOtp(EmailVerificationPurpose.REGISTRATION, 'amina@example.com', '111111'),
      attempts: 0,
      maxAttempts: 5,
      expiresAt: new Date(Date.now() + 10 * 60_000),
      usedAt: null,
      invalidatedAt: null,
    });
    await expect(
      service.verifyEmail({ email: 'amina@example.com', code: '999999' }, {}),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.emailVerificationToken.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'evt-1' },
        data: expect.objectContaining({ attempts: 1 }),
      }),
    );

    // Expired OTP
    prisma.emailVerificationToken.findFirst.mockResolvedValueOnce({
      id: 'evt-2',
      tokenHash: hashOtp(EmailVerificationPurpose.REGISTRATION, 'amina@example.com', '111111'),
      attempts: 0,
      maxAttempts: 5,
      expiresAt: new Date(Date.now() - 1000),
      usedAt: null,
      invalidatedAt: null,
    });
    await expect(
      service.verifyEmail({ email: 'amina@example.com', code: '111111' }, {}),
    ).rejects.toThrow(/expired/i);

    // Reused OTP
    prisma.emailVerificationToken.findFirst.mockResolvedValueOnce({
      id: 'evt-3',
      tokenHash: hashOtp(EmailVerificationPurpose.REGISTRATION, 'amina@example.com', '111111'),
      attempts: 0,
      maxAttempts: 5,
      expiresAt: new Date(Date.now() + 10 * 60_000),
      usedAt: new Date(),
      invalidatedAt: null,
    });
    await expect(
      service.verifyEmail({ email: 'amina@example.com', code: '111111' }, {}),
    ).rejects.toThrow(/already been used/i);
  });

  it('enforces resend rate limits without email enumeration', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'amina@example.com',
      fullName: 'Amina',
      status: UserStatus.ACTIVE,
      deletedAt: null,
      emailVerifiedAt: null,
    });

    const first = await service.resendVerification({ email: 'amina@example.com' }, {});
    expect(first.message).toMatch(/if an unverified account/i);
    expect(mailService.sendEmailVerificationOtp).toHaveBeenCalledTimes(1);

    // Immediate second call hits cooldown (429)
    await expect(
      service.resendVerification({ email: 'amina@example.com' }, {}),
    ).rejects.toThrow(HttpException);

    // Non-existent email also gets identical generic response and rate limit
    prisma.user.findUnique.mockResolvedValue(null);
    const unknownRes = await service.resendVerification({ email: 'unknown@example.com' }, {});
    expect(unknownRes.message).toBe(first.message);
    await expect(
      service.resendVerification({ email: 'unknown@example.com' }, {}),
    ).rejects.toThrow(HttpException);
  });

  it('blocks unverified users from logging in and allows verified users', async () => {
    const passwordHash = await bcrypt.hash('CorrectPass123!', 10);
    prisma.user.findUnique.mockResolvedValueOnce({
      id: 'user-1',
      email: 'unverified@example.com',
      phone: null,
      fullName: 'Unverified User',
      passwordHash,
      status: UserStatus.ACTIVE,
      emailVerifiedAt: null,
      deletedAt: null,
      timezone: 'Africa/Nairobi',
      lastLoginAt: null,
      createdAt: new Date(),
    });

    await expect(
      service.login({ email: 'unverified@example.com', password: 'CorrectPass123!' }, {}),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.userSession.create).not.toHaveBeenCalled();

    // Verified user succeeds
    prisma.user.findUnique.mockResolvedValueOnce({
      id: 'user-1',
      email: 'amina@example.com',
      phone: null,
      fullName: 'Amina Wanjiku',
      passwordHash,
      status: UserStatus.ACTIVE,
      emailVerifiedAt: new Date(),
      deletedAt: null,
      timezone: 'Africa/Nairobi',
      lastLoginAt: null,
      createdAt: new Date(),
    });
    prisma.user.update.mockResolvedValue({
      id: 'user-1',
      email: 'amina@example.com',
      phone: null,
      fullName: 'Amina Wanjiku',
      status: UserStatus.ACTIVE,
      emailVerifiedAt: new Date(),
      timezone: 'Africa/Nairobi',
      lastLoginAt: new Date(),
      createdAt: new Date(),
    });
    prisma.userSession.create.mockResolvedValue({ id: 'session-2' });

    const ok = await service.login(
      { email: 'amina@example.com', password: 'CorrectPass123!' },
      {},
    );
    expect(ok.accessToken).toBe('signed.jwt.access.token');
    expect(ok.user.emailVerified).toBe(true);
  });

  it('blocks refresh-token rotation for unverified users and revokes session', async () => {
    prisma.userSession.findUnique.mockResolvedValueOnce({
      id: 'session-unverified',
      userId: 'user-1',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      user: {
        id: 'user-1',
        email: 'unverified@example.com',
        status: UserStatus.ACTIVE,
        emailVerifiedAt: null,
        deletedAt: null,
      },
    });

    await expect(service.refresh('raw-token', {})).rejects.toThrow(UnauthorizedException);
    expect(prisma.userSession.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'session-unverified' },
        data: { revokedAt: expect.any(Date) },
      }),
    );
  });

  it('rotates refresh token and revokes all sessions on token reuse for verified users', async () => {
    prisma.userSession.findUnique.mockResolvedValueOnce({
      id: 'session-1',
      userId: 'user-1',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      user: {
        id: 'user-1',
        email: 'amina@example.com',
        phone: null,
        fullName: 'Amina',
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
        deletedAt: null,
        timezone: 'Africa/Nairobi',
        lastLoginAt: null,
        createdAt: new Date(),
      },
    });
    prisma.userSession.update.mockResolvedValue({ id: 'session-1' });
    prisma.userSession.create.mockResolvedValue({ id: 'session-2' });

    const rotated = await service.refresh('raw-token-1', {});
    expect(rotated.sessionId).toBe('session-2');

    prisma.userSession.findUnique.mockResolvedValueOnce({
      id: 'session-1',
      userId: 'user-1',
      revokedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
      user: { id: 'user-1', status: UserStatus.ACTIVE, emailVerifiedAt: new Date(), deletedAt: null },
    });

    await expect(service.refresh('raw-token-1', {})).rejects.toThrow(UnauthorizedException);
    expect(prisma.userSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'user-1', revokedAt: null } }),
    );
  });

  it('requires verification of new email before updating active verified email', async () => {
    const passwordHash = await bcrypt.hash('CurrentPass123!', 10);
    prisma.user.findUnique
      .mockResolvedValueOnce({
        id: 'user-1',
        email: 'old@example.com',
        fullName: 'Amina',
        passwordHash,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
        deletedAt: null,
      })
      .mockResolvedValueOnce(null);

    const reqRes = await service.requestEmailChange(
      'user-1',
      { currentPassword: 'CurrentPass123!', newEmail: 'new@example.com' },
      {},
    );
    expect(reqRes.pendingEmail).toBe('new@example.com');
    expect(prisma.user.update).not.toHaveBeenCalled();

    const otp = mailService.sendEmailVerificationOtp.mock.calls[0][0].otp;

    prisma.user.findUnique
      .mockResolvedValueOnce({
        id: 'user-1',
        email: 'old@example.com',
        fullName: 'Amina',
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
        deletedAt: null,
      })
      .mockResolvedValueOnce(null);

    prisma.emailVerificationToken.findFirst.mockResolvedValueOnce({
      id: 'evt-change-1',
      userId: 'user-1',
      targetEmail: 'new@example.com',
      purpose: EmailVerificationPurpose.EMAIL_CHANGE,
      tokenHash: hashOtp(EmailVerificationPurpose.EMAIL_CHANGE, 'new@example.com', otp),
      attempts: 0,
      maxAttempts: 5,
      expiresAt: new Date(Date.now() + 10 * 60_000),
      usedAt: null,
      invalidatedAt: null,
    });

    prisma.user.update.mockResolvedValueOnce({
      id: 'user-1',
      email: 'new@example.com',
      phone: null,
      fullName: 'Amina',
      status: UserStatus.ACTIVE,
      emailVerifiedAt: new Date(),
      timezone: 'Africa/Nairobi',
      lastLoginAt: null,
      createdAt: new Date(),
    });

    const confirmRes = await service.confirmEmailChange(
      'user-1',
      'session-1',
      { newEmail: 'new@example.com', code: otp },
      {},
    );

    expect(confirmRes.user.email).toBe('new@example.com');
    expect(confirmRes.user.emailVerified).toBe(true);
    expect(prisma.userSession.updateMany).toHaveBeenCalled();
  });

  it('permits configured demo account bypass in development, but NEVER in production', async () => {
    const passwordHash = await bcrypt.hash('DemoPass123!', 10);
    const demoUser = {
      id: 'demo-1',
      email: 'demo@pesa-plan.local',
      phone: null,
      fullName: 'Demo User',
      passwordHash,
      status: UserStatus.ACTIVE,
      emailVerifiedAt: null,
      deletedAt: null,
      timezone: 'Africa/Nairobi',
      lastLoginAt: null,
      createdAt: new Date(),
    };

    const devService = createServiceWithConfig({
      nodeEnv: 'development',
      'auth.allowDevDemoBypass': true,
      'auth.devDemoEmails': ['demo@pesa-plan.local'],
    });

    prisma.user.findUnique.mockResolvedValueOnce(demoUser);
    prisma.user.update.mockResolvedValueOnce({ ...demoUser, lastLoginAt: new Date() });
    prisma.userSession.create.mockResolvedValueOnce({ id: 'demo-session' });

    const devLogin = await devService.login(
      { email: 'demo@pesa-plan.local', password: 'DemoPass123!' },
      {},
    );
    expect(devLogin.accessToken).toBe('signed.jwt.access.token');

    // In production, even with the same flags, bypass MUST be rejected
    const prodService = createServiceWithConfig({
      nodeEnv: 'production',
      'auth.allowDevDemoBypass': true,
      'auth.devDemoEmails': ['demo@pesa-plan.local'],
    });

    prisma.user.findUnique.mockResolvedValueOnce(demoUser);
    await expect(
      prodService.login({ email: 'demo@pesa-plan.local', password: 'DemoPass123!' }, {}),
    ).rejects.toThrow(ForbiddenException);
  });

  it('invalidates session on logout and all sessions on logoutAll', async () => {
    prisma.userSession.findUnique.mockResolvedValue({
      id: 'session-1',
      userId: 'user-1',
      revokedAt: null,
    });
    prisma.userSession.update.mockResolvedValue({ id: 'session-1' });

    await service.logout('session-1', undefined, {});
    expect(prisma.userSession.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'session-1' },
        data: expect.objectContaining({ revokedAt: expect.any(Date) }),
      }),
    );

    await service.logoutAll('user-1', {});
    expect(prisma.userSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-1', revokedAt: null },
      }),
    );
  });

  it('issues password reset OTP, enforces rate limits, and avoids email enumeration', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'amina@example.com',
      fullName: 'Amina Wanjiku',
      status: UserStatus.ACTIVE,
      deletedAt: null,
    });

    const res = await service.forgotPassword({ email: 'amina@example.com' }, {});
    expect(res.message).toMatch(/if an active account matches/i);
    expect(mailService.sendPasswordResetOtp).toHaveBeenCalledTimes(1);

    const sentOtp = mailService.sendPasswordResetOtp.mock.calls[0][0].otp;
    expect(sentOtp).toMatch(/^\d{6}$/);

    const storedTokenData = prisma.emailVerificationToken.create.mock.calls[0][0].data;
    expect(storedTokenData.purpose).toBe(EmailVerificationPurpose.PASSWORD_RESET);
    expect(storedTokenData.tokenHash).toBe(
      hashOtp(EmailVerificationPurpose.PASSWORD_RESET, 'amina@example.com', sentOtp),
    );

    // Rate limit on immediate repeat
    await expect(
      service.forgotPassword({ email: 'amina@example.com' }, {}),
    ).rejects.toThrow(HttpException);

    // Unknown email returns identical generic message and is also rate-limited
    prisma.user.findUnique.mockResolvedValue(null);
    const unknownRes = await service.forgotPassword({ email: 'nobody@example.com' }, {});
    expect(unknownRes.message).toBe(res.message);
    await expect(
      service.forgotPassword({ email: 'nobody@example.com' }, {}),
    ).rejects.toThrow(HttpException);
  });

  it('resets password with valid OTP, revokes sessions, and rejects invalid/expired/used OTPs', async () => {
    const otp = '739104';
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'amina@example.com',
      fullName: 'Amina',
      status: UserStatus.ACTIVE,
      deletedAt: null,
      emailVerifiedAt: new Date('2026-01-01T00:00:00Z'),
    });

    // Wrong OTP
    prisma.emailVerificationToken.findFirst.mockResolvedValueOnce({
      id: 'rst-1',
      tokenHash: hashOtp(EmailVerificationPurpose.PASSWORD_RESET, 'amina@example.com', otp),
      attempts: 0,
      maxAttempts: 5,
      expiresAt: new Date(Date.now() + 10 * 60_000),
      usedAt: null,
      invalidatedAt: null,
    });
    await expect(
      service.resetPassword(
        { email: 'amina@example.com', code: '000000', newPassword: 'NewStrongPass123!' },
        {},
      ),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.user.update).not.toHaveBeenCalled();

    // Expired OTP
    prisma.emailVerificationToken.findFirst.mockResolvedValueOnce({
      id: 'rst-2',
      tokenHash: hashOtp(EmailVerificationPurpose.PASSWORD_RESET, 'amina@example.com', otp),
      attempts: 0,
      maxAttempts: 5,
      expiresAt: new Date(Date.now() - 1000),
      usedAt: null,
      invalidatedAt: null,
    });
    await expect(
      service.resetPassword(
        { email: 'amina@example.com', code: otp, newPassword: 'NewStrongPass123!' },
        {},
      ),
    ).rejects.toThrow(/expired/i);

    // Already used OTP
    prisma.emailVerificationToken.findFirst.mockResolvedValueOnce({
      id: 'rst-3',
      tokenHash: hashOtp(EmailVerificationPurpose.PASSWORD_RESET, 'amina@example.com', otp),
      attempts: 0,
      maxAttempts: 5,
      expiresAt: new Date(Date.now() + 10 * 60_000),
      usedAt: new Date(),
      invalidatedAt: null,
    });
    await expect(
      service.resetPassword(
        { email: 'amina@example.com', code: otp, newPassword: 'NewStrongPass123!' },
        {},
      ),
    ).rejects.toThrow(/already been used/i);

    // Valid OTP resets password, invalidates other tokens, revokes all sessions, and does NOT auto-login
    prisma.emailVerificationToken.findFirst.mockResolvedValueOnce({
      id: 'rst-4',
      tokenHash: hashOtp(EmailVerificationPurpose.PASSWORD_RESET, 'amina@example.com', otp),
      attempts: 0,
      maxAttempts: 5,
      expiresAt: new Date(Date.now() + 10 * 60_000),
      usedAt: null,
      invalidatedAt: null,
    });

    const resetResult = await service.resetPassword(
      { email: 'amina@example.com', code: otp, newPassword: 'NewStrongPass123!' },
      { ipAddress: '127.0.0.1' },
    );

    expect(resetResult.message).toMatch(/reset successfully/i);
    expect((resetResult as unknown as Record<string, unknown>).accessToken).toBeUndefined();
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'user-1' },
        data: { passwordHash: expect.any(String) },
      }),
    );
    const updatedHash = prisma.user.update.mock.calls[0][0].data.passwordHash;
    expect(await bcrypt.compare('NewStrongPass123!', updatedHash)).toBe(true);
    expect(prisma.userSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-1', revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      }),
    );
    expect(prisma.emailVerificationToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-1',
          purpose: EmailVerificationPurpose.PASSWORD_RESET,
        }),
      }),
    );
  });
});
