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
    financialAccount: { create: jest.Mock; findUnique: jest.Mock; findMany: jest.Mock; update: jest.Mock; delete: jest.Mock };
    accountConfiguration: { create: jest.Mock };
    accountMembership: { create: jest.Mock; findMany: jest.Mock; upsert: jest.Mock };
    groupMembership: { findUnique: jest.Mock };
    journalEntry: { count: jest.Mock };
    financialTransaction: { count: jest.Mock; deleteMany: jest.Mock };
    transactionReference: { deleteMany: jest.Mock };
    ledgerAccount: { deleteMany: jest.Mock };
    auditLog: { updateMany: jest.Mock; findMany: jest.Mock };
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
        findMany: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      accountConfiguration: { create: jest.fn() },
      accountMembership: { create: jest.fn(), findMany: jest.fn(), upsert: jest.fn() },
      groupMembership: { findUnique: jest.fn() },
      journalEntry: { count: jest.fn() },
      financialTransaction: { count: jest.fn(), deleteMany: jest.fn() },
      transactionReference: { deleteMany: jest.fn() },
      ledgerAccount: { deleteMany: jest.fn() },
      auditLog: { updateMany: jest.fn(), findMany: jest.fn() },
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

  it('lists multiple accounts per group with derived balances', async () => {
    prisma.groupMembership.findUnique.mockResolvedValue({
      id: 'gm-1',
      status: GroupMembershipStatus.ACTIVE,
      role: {
        id: 'r-1',
        code: 'OWNER',
        name: 'Group Owner',
        rolePermissions: [{ permission: { code: 'VIEW_ACCOUNT' } }],
      },
    });
    prisma.financialAccount.findMany.mockResolvedValue([
      {
        id: 'acct-1',
        groupId: 'grp-1',
        name: 'Harambee',
        accountType: AccountType.FUNDRAISING,
        description: null,
        purpose: null,
        currency: 'KES',
        status: AccountStatus.ACTIVE,
        contributionVisibility: 'TRANSPARENT',
        configuration: null,
        createdAt: new Date(),
        _count: { transactions: 2, memberships: 3 },
        memberships: [
          {
            status: 'ACTIVE',
            role: {
              id: 'r-1',
              code: 'OWNER',
              name: 'Group Owner',
              rolePermissions: [{ permission: { code: 'VIEW_ACCOUNT' } }],
            },
            permissionOverrides: [],
          },
        ],
      },
      {
        id: 'acct-2',
        groupId: 'grp-1',
        name: 'Welfare',
        accountType: AccountType.WELFARE_EMERGENCY,
        description: null,
        purpose: null,
        currency: 'KES',
        status: AccountStatus.ACTIVE,
        contributionVisibility: 'PRIVATE',
        configuration: null,
        createdAt: new Date(),
        _count: { transactions: 0, memberships: 1 },
        memberships: [
          {
            status: 'ACTIVE',
            role: {
              id: 'r-2',
              code: 'TREASURER',
              name: 'Treasurer',
              rolePermissions: [{ permission: { code: 'VIEW_ACCOUNT' } }],
            },
            permissionOverrides: [],
          },
        ],
      },
    ]);
    ledgerService.getRecordedBalancesForAccounts.mockResolvedValue(
      new Map([
        ['acct-1', '5000.00'],
        ['acct-2', '0.00'],
      ]),
    );

    const accounts = await service.listGroupAccounts('grp-1', 'user-1');
    expect(accounts).toHaveLength(2);
    expect(accounts[0].recordedBalance).toBe('5000.00');
    expect(accounts[1].recordedBalance).toBe('0.00');
  });

  it('deactivates an account while preserving history and blocks updates to closed accounts', async () => {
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
      permissions: ['CLOSE_ACCOUNT', 'MANAGE_ACCOUNT_SETTINGS'],
    };

    prisma.financialAccount.findUnique.mockResolvedValueOnce({
      id: 'acct-1',
      status: AccountStatus.ACTIVE,
    });
    prisma.financialAccount.update.mockResolvedValueOnce({
      id: 'acct-1',
      status: AccountStatus.CLOSED,
    });

    const closed = await service.deactivateAccount('acct-1', 'user-1', ctx, {
      status: AccountStatus.CLOSED,
    });
    expect(closed.status).toBe(AccountStatus.CLOSED);
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ACCOUNT_DEACTIVATED' }),
      prisma,
    );

    prisma.financialAccount.findUnique.mockResolvedValueOnce({
      id: 'acct-1',
      status: AccountStatus.CLOSED,
    });
    await expect(
      service.updateAccount('acct-1', 'user-1', ctx, { name: 'Renamed' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('deletes an unused account and preserves audit trail by unlinking FK', async () => {
    prisma.financialAccount.findUnique.mockResolvedValue({
      id: 'acct-unused',
      name: 'Unused',
      accountType: AccountType.CUSTOM,
    });
    prisma.journalEntry.count.mockResolvedValue(0);
    prisma.financialTransaction.count.mockResolvedValue(0);

    const ctx: ActiveAccountContext = {
      membershipId: 'am-1',
      accountId: 'acct-unused',
      groupId: 'grp-1',
      accountStatus: 'ACTIVE',
      accountType: 'CUSTOM',
      currency: 'KES',
      roleId: 'r-1',
      roleCode: 'OWNER',
      roleName: 'Group Owner',
      permissions: ['CLOSE_ACCOUNT'],
    };

    const res = await service.deleteAccount('acct-unused', 'user-1', ctx);
    expect(res).toEqual({ deleted: true, id: 'acct-unused' });
    expect(prisma.auditLog.updateMany).toHaveBeenCalledWith({
      where: { financialAccountId: 'acct-unused' },
      data: { financialAccountId: null },
    });
    expect(prisma.financialAccount.delete).toHaveBeenCalledWith({ where: { id: 'acct-unused' } });
  });

  it('reopens a closed account with reason, preserves closure history, and logs audit', async () => {
    const closedAt = new Date('2026-12-01T10:00:00.000Z');
    const ctx: ActiveAccountContext = {
      membershipId: 'am-1',
      accountId: 'acct-1',
      groupId: 'grp-1',
      accountStatus: 'CLOSED',
      accountType: 'FUNDRAISING',
      currency: 'KES',
      roleId: 'r-1',
      roleCode: 'OWNER',
      roleName: 'Group Owner',
      permissions: ['REOPEN_FINANCIAL_ACCOUNT'],
    };

    prisma.financialAccount.findUnique.mockResolvedValueOnce({
      id: 'acct-1',
      name: 'Medical Fund',
      status: AccountStatus.CLOSED,
      closedById: 'user-closer',
      closedAt,
      reopenCount: 0,
    });
    prisma.financialAccount.update.mockResolvedValueOnce({
      id: 'acct-1',
      name: 'Medical Fund',
      status: AccountStatus.ACTIVE,
      closedById: 'user-closer',
      closedAt,
      reopenedById: 'user-1',
      lastReopenReason: 'Final pledge received after closure',
      reopenCount: 1,
    });

    const reopened = await service.reopenAccount('acct-1', 'user-1', ctx, {
      reason: 'Final pledge received after closure',
    });

    expect(reopened.status).toBe(AccountStatus.ACTIVE);
    expect(reopened.closedById).toBe('user-closer');
    expect(reopened.closedAt).toEqual(closedAt);
    expect(reopened.reopenCount).toBe(1);
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ACCOUNT_REOPENED',
        financialAccountId: 'acct-1',
        newValues: expect.objectContaining({
          status: AccountStatus.ACTIVE,
          reason: 'Final pledge received after closure',
          reopenCount: 1,
        }),
      }),
      prisma,
    );
  });

  it('rejects reopening an active account or reopening without a valid reason', async () => {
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
      permissions: ['REOPEN_FINANCIAL_ACCOUNT'],
    };

    prisma.financialAccount.findUnique.mockResolvedValueOnce({
      id: 'acct-1',
      status: AccountStatus.ACTIVE,
    });
    await expect(
      service.reopenAccount('acct-1', 'user-1', ctx, { reason: 'Valid reason' }),
    ).rejects.toThrow(BadRequestException);

    prisma.financialAccount.findUnique.mockResolvedValueOnce({
      id: 'acct-1',
      status: AccountStatus.CLOSED,
    });
    await expect(
      service.reopenAccount('acct-1', 'user-1', ctx, { reason: '  no  ' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('lists group financial accounts for an active group member without per-account membership, while excluding account-suspended and non-group users', async () => {
    prisma.groupMembership.findUnique.mockResolvedValue({
      id: 'gm-2',
      status: GroupMembershipStatus.ACTIVE,
      role: {
        id: 'role-member',
        code: 'MEMBER',
        name: 'Member',
        rolePermissions: [
          { permission: { code: 'VIEW_ACCOUNT' } },
          { permission: { code: 'VIEW_SUMMARY' } },
        ],
      },
    });
    prisma.financialAccount.findMany.mockResolvedValue([
      {
        id: 'acct-1',
        groupId: 'grp-1',
        name: 'General Fund',
        accountType: AccountType.FUNDRAISING,
        description: null,
        purpose: null,
        currency: 'KES',
        status: AccountStatus.ACTIVE,
        contributionVisibility: 'TRANSPARENT',
        configuration: { reconciliationPolicy: 'EXTERNAL_RECONCILIATION_OPTIONAL' },
        createdAt: new Date('2026-12-01T00:00:00Z'),
        _count: { transactions: 2, memberships: 1 },
        memberships: [],
      },
      {
        id: 'acct-2',
        groupId: 'grp-1',
        name: 'Restricted Account',
        accountType: AccountType.CUSTOM,
        description: null,
        purpose: null,
        currency: 'KES',
        status: AccountStatus.ACTIVE,
        contributionVisibility: 'TRANSPARENT',
        configuration: null,
        createdAt: new Date('2026-12-02T00:00:00Z'),
        _count: { transactions: 0, memberships: 1 },
        memberships: [{ status: 'SUSPENDED', role: { id: 'r', code: 'MEMBER', name: 'Member', rolePermissions: [] }, permissionOverrides: [] }],
      },
    ]);
    ledgerService.getRecordedBalancesForAccounts.mockResolvedValue(new Map([['acct-1', '5000.00']]));

    const visible = await service.listGroupAccounts('grp-1', 'user-2');
    expect(visible).toHaveLength(1);
    expect(visible[0].id).toBe('acct-1');
    expect(visible[0].recordedBalance).toBe('5000.00');
    expect(visible[0].currentUserRole.code).toBe('MEMBER');
    expect(visible[0].permissions).toEqual(['VIEW_ACCOUNT', 'VIEW_SUMMARY']);

    // Suspended or non-member of the group sees nothing
    prisma.groupMembership.findUnique.mockResolvedValueOnce({
      id: 'gm-2',
      status: GroupMembershipStatus.SUSPENDED,
      role: { id: 'role-member', code: 'MEMBER', name: 'Member', rolePermissions: [] },
    });
    await expect(service.listGroupAccounts('grp-1', 'user-2')).resolves.toEqual([]);

    prisma.groupMembership.findUnique.mockResolvedValueOnce(null);
    await expect(service.listGroupAccounts('grp-1', 'outsider')).resolves.toEqual([]);
  });

  it('prevents unverified users from creating or participating in financial accounts', async () => {
    (prisma as unknown as Record<string, unknown>).user = {
      findUnique: jest.fn().mockResolvedValue({
        id: 'user-unverified',
        emailVerifiedAt: null,
      }),
    };

    await expect(
      service.createAccount('grp-1', 'user-unverified', {
        name: 'Blocked Account',
        accountType: AccountType.FUNDRAISING,
      }),
    ).rejects.toThrow(/Email verification is required/i);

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
      service.addAccountMember('acct-1', 'actor-1', ctx, {
        userId: 'user-unverified',
        roleCode: 'MEMBER',
      }),
    ).rejects.toThrow(/Email verification is required/i);
  });
});
