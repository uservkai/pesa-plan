import { AccountMembershipStatus, AccountStatus, AccountType, GroupMembershipStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RbacService } from './rbac.service';

describe('RbacService', () => {
  let service: RbacService;
  let prisma: {
    financialAccount: { findUnique: jest.Mock };
    groupMembership: { findUnique: jest.Mock };
    accountMembership: { findUnique: jest.Mock };
  };

  beforeEach(() => {
    prisma = {
      financialAccount: { findUnique: jest.fn() },
      groupMembership: { findUnique: jest.fn() },
      accountMembership: { findUnique: jest.fn() },
    };
    service = new RbacService(prisma as unknown as PrismaService);
  });

  it('grants group member account context using group role permissions when no explicit AccountMembership exists', async () => {
    prisma.financialAccount.findUnique.mockResolvedValue({
      id: 'acct-1',
      groupId: 'grp-1',
      status: AccountStatus.ACTIVE,
      accountType: AccountType.FUNDRAISING,
      currency: 'KES',
    });
    prisma.groupMembership.findUnique.mockResolvedValue({
      id: 'gm-2',
      status: GroupMembershipStatus.ACTIVE,
      officialPosition: null,
      group: { status: 'ACTIVE' },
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
    prisma.accountMembership.findUnique.mockResolvedValue(null);

    const ctx = await service.getActiveAccountContext('acct-1', 'user-2');
    expect(ctx).not.toBeNull();
    expect(ctx?.roleCode).toBe('MEMBER');
    expect(ctx?.permissions).toEqual(['VIEW_ACCOUNT', 'VIEW_SUMMARY']);
    await expect(service.hasAccountPermission('acct-1', 'user-2', 'VIEW_ACCOUNT')).resolves.toBe(true);
    await expect(service.hasAccountPermission('acct-1', 'user-2', 'MANAGE_TRANSACTIONS')).resolves.toBe(false);
  });

  it('denies access if user is removed/suspended from the group or explicitly suspended on the account', async () => {
    prisma.financialAccount.findUnique.mockResolvedValue({
      id: 'acct-1',
      groupId: 'grp-1',
      status: AccountStatus.ACTIVE,
      accountType: AccountType.FUNDRAISING,
      currency: 'KES',
    });

    // Group membership suspended
    prisma.groupMembership.findUnique.mockResolvedValueOnce({
      id: 'gm-2',
      status: GroupMembershipStatus.SUSPENDED,
      group: { status: 'ACTIVE' },
      role: { id: 'r', code: 'MEMBER', name: 'Member', rolePermissions: [] },
    });
    await expect(service.getActiveAccountContext('acct-1', 'user-2')).resolves.toBeNull();

    // Active in group, but explicitly removed from account
    prisma.groupMembership.findUnique.mockResolvedValueOnce({
      id: 'gm-2',
      status: GroupMembershipStatus.ACTIVE,
      group: { status: 'ACTIVE' },
      role: {
        id: 'r',
        code: 'MEMBER',
        name: 'Member',
        rolePermissions: [{ permission: { code: 'VIEW_ACCOUNT' } }],
      },
    });
    prisma.accountMembership.findUnique.mockResolvedValueOnce({
      id: 'am-2',
      status: AccountMembershipStatus.REMOVED,
      role: { id: 'r', code: 'MEMBER', name: 'Member', rolePermissions: [] },
      permissionOverrides: [],
    });
    await expect(service.getActiveAccountContext('acct-1', 'user-2')).resolves.toBeNull();
  });
});
