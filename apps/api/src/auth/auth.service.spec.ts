import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { UserStatus } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  let service: AuthService;
  let prisma: {
    user: { findUnique: jest.Mock; create: jest.Mock; update: jest.Mock };
    userSession: { findUnique: jest.Mock; create: jest.Mock; update: jest.Mock; updateMany: jest.Mock };
    passwordResetToken: { create: jest.Mock; findUnique: jest.Mock; update: jest.Mock };
    $transaction: jest.Mock;
  };
  let jwtService: { signAsync: jest.Mock };
  let auditService: { log: jest.Mock };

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
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma)),
    };

    jwtService = {
      signAsync: jest.fn().mockResolvedValue('signed.jwt.access.token'),
    };

    const configService = {
      get: jest.fn((key: string, defaultVal?: unknown) => {
        const map: Record<string, unknown> = {
          timezone: 'Africa/Nairobi',
          'jwt.accessSecret': 'test-access-secret',
          'jwt.accessExpiresIn': '15m',
          'jwt.refreshExpiresIn': '7d',
        };
        return map[key] ?? defaultVal;
      }),
    } as unknown as ConfigService;

    auditService = {
      log: jest.fn().mockResolvedValue(undefined),
    };

    service = new AuthService(
      prisma as unknown as PrismaService,
      jwtService as unknown as JwtService,
      configService,
      auditService as unknown as AuditService,
    );
  });

  it('registers a user with hashed password and hashed refresh token', async () => {
    prisma.user.findUnique.mockResolvedValue(null);

    prisma.user.create.mockImplementation(
      async ({ data }: { data: Record<string, any> }) => ({
        id: 'user-1',
        email: data.email,
        phone: data.phone,
        fullName: data.fullName,
        passwordHash: data.passwordHash,
        status: UserStatus.ACTIVE,
        timezone: data.timezone,
        lastLoginAt: data.lastLoginAt,
        createdAt: new Date(),
        sessions: [
          {
            id: 'session-1',
            userId: 'user-1',
            ...data.sessions.create,
          },
        ],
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

    expect(result.user.email).toBe('amina@example.com');
    expect((result.user as unknown as Record<string, unknown>).passwordHash).toBeUndefined();
    expect(result.accessToken).toBe('signed.jwt.access.token');
    expect(result.sessionId).toBe('session-1');

    const createdUserArg = prisma.user.create.mock.calls[0][0];

    expect(createdUserArg.include).toEqual({ sessions: true });

    const createdUserData = createdUserArg.data;

    expect(createdUserData.passwordHash).not.toBe('StrongPassword123!');
    expect(
      await bcrypt.compare('StrongPassword123!', createdUserData.passwordHash),
    ).toBe(true);

    const createdSessionData = createdUserData.sessions.create;

    expect(createdSessionData.refreshTokenHash).not.toBe(result.refreshToken);
    expect(createdSessionData.refreshTokenHash).toHaveLength(64);
    expect(createdSessionData.ipAddress).toBe('127.0.0.1');

    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'user-1',
        action: 'USER_REGISTERED',
      }),
    );

    expect(prisma.userSession.create).not.toHaveBeenCalled();
  });

  it('logs in with valid credentials and rejects invalid password', async () => {
    const passwordHash = await bcrypt.hash('CorrectPass123!', 10);
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'amina@example.com',
      phone: null,
      fullName: 'Amina Wanjiku',
      passwordHash,
      status: UserStatus.ACTIVE,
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

    await expect(
      service.login({ email: 'amina@example.com', password: 'WrongPassword!' }, {}),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rotates refresh token and revokes all sessions on token reuse', async () => {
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
    expect(prisma.userSession.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'session-1' } }),
    );

    prisma.userSession.findUnique.mockResolvedValueOnce({
      id: 'session-1',
      userId: 'user-1',
      revokedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
      user: { id: 'user-1', status: UserStatus.ACTIVE, deletedAt: null },
    });

    await expect(service.refresh('raw-token-1', {})).rejects.toThrow(UnauthorizedException);
    expect(prisma.userSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'user-1', revokedAt: null } }),
    );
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
});