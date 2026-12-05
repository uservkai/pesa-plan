import { ExecutionContext, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../prisma/prisma.service';
import { AccountPermissionGuard } from './account-permission.guard';
import { RbacService } from './rbac.service';

describe('AccountPermissionGuard', () => {
  const accountA = '11111111-1111-4111-8111-111111111111';
  const accountB = '22222222-2222-4222-8222-222222222222';

  let reflector: Reflector;
  let rbacService: { getActiveAccountContext: jest.Mock };
  let prisma: { financialAccount: { findUnique: jest.Mock } };
  let guard: AccountPermissionGuard;

  beforeEach(() => {
    reflector = new Reflector();
    rbacService = { getActiveAccountContext: jest.fn() };
    prisma = { financialAccount: { findUnique: jest.fn() } };
    guard = new AccountPermissionGuard(
      reflector,
      rbacService as unknown as RbacService,
      prisma as unknown as PrismaService,
    );
  });

  function createContext(accountId: string, permissions: string[] = []): ExecutionContext {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(permissions);
    const request = {
      user: { id: 'user-1', email: 'u@example.com', fullName: 'User', sessionId: 's-1' },
      params: { accountId },
    };
    return {
      switchToHttp: () => ({ getRequest: () => request }),
      getHandler: () => (() => undefined),
      getClass: () => class Dummy {},
    } as unknown as ExecutionContext;
  }

  it('rejects when financial account does not exist', async () => {
    prisma.financialAccount.findUnique.mockResolvedValue(null);
    await expect(guard.canActivate(createContext(accountA, ['VIEW_ACCOUNT']))).rejects.toThrow(
      NotFoundException,
    );
  });

  it('enforces account-level isolation even for members of the same group', async () => {
    prisma.financialAccount.findUnique.mockResolvedValue({ id: accountB });
    rbacService.getActiveAccountContext.mockResolvedValue(null);

    await expect(guard.canActivate(createContext(accountB, ['VIEW_ACCOUNT']))).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('distinguishes viewing vs recording vs managing permissions', async () => {
    prisma.financialAccount.findUnique.mockResolvedValue({ id: accountA });
    rbacService.getActiveAccountContext.mockResolvedValue({
      membershipId: 'am-1',
      accountId: accountA,
      groupId: 'grp-1',
      accountStatus: 'ACTIVE',
      accountType: 'FUNDRAISING',
      currency: 'KES',
      roleId: 'r-member',
      roleCode: 'MEMBER',
      roleName: 'Member',
      permissions: ['VIEW_ACCOUNT', 'VIEW_SUMMARY'],
    });

    await expect(guard.canActivate(createContext(accountA, ['VIEW_ACCOUNT']))).resolves.toBe(true);
    await expect(
      guard.canActivate(createContext(accountA, ['RECORD_TRANSACTION'])),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      guard.canActivate(createContext(accountA, ['MANAGE_TRANSACTIONS'])),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      guard.canActivate(createContext(accountA, ['APPROVE_EXPENSE'])),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      guard.canActivate(createContext(accountA, ['RECONCILE_TRANSACTIONS'])),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      guard.canActivate(createContext(accountA, ['EXPORT_REPORTS'])),
    ).rejects.toThrow(ForbiddenException);
  });
});
