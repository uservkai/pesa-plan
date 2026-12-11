import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { UserStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from './jwt-auth.guard';

describe('JwtAuthGuard', () => {
  function createExecutionContext(): { context: ExecutionContext; request: Record<string, unknown> } {
    const request: Record<string, unknown> = {
      headers: { authorization: 'Bearer valid.jwt.token' },
    };
    const context = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as unknown as ExecutionContext;
    return { context, request };
  }

  function buildGuard(configMap: Record<string, unknown>, emailVerifiedAt: Date | null, email = 'user@example.com') {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue(false),
    } as unknown as Reflector;

    const jwtService = {
      verifyAsync: jest.fn().mockResolvedValue({
        sub: 'user-1',
        email,
        sessionId: 'session-1',
        type: 'access',
      }),
    } as unknown as JwtService;

    const configService = {
      get: jest.fn((key: string, defaultVal?: unknown) => configMap[key] ?? defaultVal),
    } as unknown as ConfigService;

    const prisma = {
      userSession: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'session-1',
          userId: 'user-1',
          revokedAt: null,
          expiresAt: new Date(Date.now() + 60_000),
          user: {
            id: 'user-1',
            email,
            fullName: 'Test User',
            status: UserStatus.ACTIVE,
            emailVerifiedAt,
            deletedAt: null,
          },
        }),
      },
    } as unknown as PrismaService;

    return new JwtAuthGuard(reflector, jwtService, configService, prisma);
  }

  it('blocks protected API access when user email is not verified', async () => {
    const guard = buildGuard(
      { nodeEnv: 'development', 'jwt.accessSecret': 'secret', 'auth.allowDevDemoBypass': false },
      null,
    );
    const { context } = createExecutionContext();

    await expect(guard.canActivate(context)).rejects.toThrow(ForbiddenException);
  });

  it('allows protected API access when user email is verified', async () => {
    const guard = buildGuard(
      { nodeEnv: 'production', 'jwt.accessSecret': 'secret', 'auth.allowDevDemoBypass': false },
      new Date(),
    );
    const { context, request } = createExecutionContext();

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual(
      expect.objectContaining({ id: 'user-1', email: 'user@example.com', sessionId: 'session-1' }),
    );
  });

  it('allows dev demo bypass in development when configured, but NEVER in production', async () => {
    const devGuard = buildGuard(
      {
        nodeEnv: 'development',
        'jwt.accessSecret': 'secret',
        'auth.allowDevDemoBypass': true,
        'auth.devDemoEmails': ['demo@pesa-plan.local'],
      },
      null,
      'demo@pesa-plan.local',
    );
    const { context: devCtx } = createExecutionContext();
    await expect(devGuard.canActivate(devCtx)).resolves.toBe(true);

    const prodGuard = buildGuard(
      {
        nodeEnv: 'production',
        'jwt.accessSecret': 'secret',
        'auth.allowDevDemoBypass': true,
        'auth.devDemoEmails': ['demo@pesa-plan.local'],
      },
      null,
      'demo@pesa-plan.local',
    );
    const { context: prodCtx } = createExecutionContext();
    await expect(prodGuard.canActivate(prodCtx)).rejects.toThrow(ForbiddenException);
  });
});
