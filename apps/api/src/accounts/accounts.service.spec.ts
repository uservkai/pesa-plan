import { BadRequestException } from '@nestjs/common';
import { AccountStatus, AccountType, GroupMembershipStatus } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { LedgerService } from '../ledger/ledger.service';
import { PrismaService } from '../prisma/prisma.service';
import { ActiveAccountContext, RbacService } from '../rbac/rbac.service';
import { AccountsService } from './accounts.service';

describe('AccountsService', () => {
  let service: AccountsService;
  let prisma: {
    group: { findUnique: jest.Mock };
    role: { findUnique: jest.Mock };
    financialAccount: { create: jest.Mock; findUnique: jest.Mock; update: jest.Mock; delete: jest.Mock };
    accountConfiguration: { create: jest.Mock };
    accountMembership: { create: jest.Mock; findMany: jest.Mock; upsert: jest.Mock };
    groupMembership: { findUnique: jest.Mock };
    journalEntry: { count: jest.Mock };
    financialTransaction: { count: jest.Mock };
    $transaction: jest.Mock;
  };
  let rbacService: { ensureSystemRolesAndPermissions: jest.Mock };
  let ledgerService: {
    seedDefaultChartOfAccounts: jest.Mock;
    getRecordedBalancesForAccounts: jest.Mock;
  };
  let auditService: { log: jest.Mock };

  beforeEach(() => {
    prisma = {
      group: { findUnique: jest.fn() },
      role: { findUnique: jest.fn() },
      financialAccount: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      accountConfiguration: { create: jest.fn() },
      accountMembership: { create: jest.fn(), findMany: jest.fn(), upsert: jest.fn() },
      groupMembership: { findUnique: jest.fn() },
      journalEntry: { count: jest.fn() },
      financialTransaction: { count: jest.fn() },
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma)),
    };
    rbacService = { ensureSystemRolesAndPermissions: jest.fn().mockResolvedValue(undefined) };
    ledgerService = {
      seedDefaultChartOfAccounts: jest.fn().mockResolvedValue(undefined),
      getRecordedBalancesForAccounts: jest.fn().mockResolvedValue(new Map()),
    };
    auditService = { log: jest.fn().mockResolvedValue(undefined) };

    service = new AccountsService(
      prisma as unknown as PrismaService,
      rbacService as unknown as RbacService,
      ledgerService as unknown as LedgerService,
      auditService as unknown as AuditService,
    );
  });

  it('creates an account, assigns creator membership, and seeds chart of accounts', async () => {
    prisma.group.findUnique.mockResolvedValue({ id: 'grp-1', currency: 'KES' });
    prisma.role.findUnique.mockResolvedValue({ id: 'role-owner', code: 'OWNER', name: 'Group Owner' });
    prisma.financialAccount.create.mockResolvedValue({
      id: 'acct-1',
      groupId: 'grp-1',
      name: 'Harambee Fund',
      accountType: AccountType.FUNDRAISING,
      currency: 'KES',
      status: AccountStatus.ACTIVE,
    });

    const res = await service.createAccount('grp-1', 'user-1', {
      name: 'Harambee Fund',
      accountType: AccountType.FUNDRAISING,
    });

    expect(res.recordedBalance).toBe('0.00');
    expect(prisma.accountMembership.create).toHaveBeenCalledTimes(1);
    expect(ledgerService.seedDefaultChartOfAccounts).toHaveBeenCalledWith('acct-1', prisma);
  });

  it('prevents granting account access to a user outside the parent group', async () => {
    prisma.groupMembership.findUnique.mockResolvedValue(null);

    const ctx: ActiveAccountContext = {
      membershipId: 'am-1',
      accountId: 'acct-1',
      groupId: 'grp-1',
      accountStatus: 'ACTIVE',
      accountType: 'FUNDRAISING',
      currency: 'KES',
      roleId: 'r-1',
      roleCode: 'OWNER',
      roleName: 'Group Owner',
      permissions: ['MANAGE_MEMBERS'],
    };

    await expect(
      service.addAccountMember('acct-1', 'user-1', ctx, {
        userId: 'outsider-user',
        roleCode: 'MEMBER',
      }),
    ).rejects.toThrow(BadRequestException);

    prisma.groupMembership.findUnique.mockResolvedValue({
      status: GroupMembershipStatus.REMOVED,
    });
    await expect(
      service.addAccountMember('acct-1', 'user-1', ctx, {
        userId: 'removed-user',
        roleCode: 'MEMBER',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('prevents deleting an account that has posted financial activity', async () => {
    prisma.financialAccount.findUnique.mockResolvedValue({
      id: 'acct-1',
      name: 'Harambee Fund',
      accountType: AccountType.FUNDRAISING,
    });
    prisma.journalEntry.count.mockResolvedValue(2);
    prisma.financialTransaction.count.mockResolvedValue(2);

    const ctx: ActiveAccountContext = {
      membershipId: 'am-1',
      accountId: 'acct-1',
      groupId: 'grp-1',
      accountStatus: 'ACTIVE',
      accountType: 'FUNDRAISING',
      currency: 'KES',
      roleId: 'r-1',
      roleCode: 'OWNER',
      roleName: 'Group Owner',
      permissions: ['CLOSE_ACCOUNT'],
    };

    await expect(service.deleteAccount('acct-1', 'user-1', ctx)).rejects.toThrow(BadRequestException);
    expect(prisma.financialAccount.delete).not.toHaveBeenCalled();
  });
});
