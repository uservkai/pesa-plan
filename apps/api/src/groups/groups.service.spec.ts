import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { GroupMembershipStatus, GroupStatus, InvitationStatus, OfficialPosition, RoleScope } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { ActiveGroupContext, RbacService } from '../rbac/rbac.service';
import { GroupsService } from './groups.service';

describe('GroupsService', () => {
  let service: GroupsService;
  let prisma: {
    role: { findUnique: jest.Mock };
    group: { findUnique: jest.Mock; create: jest.Mock; update: jest.Mock };
    groupMembership: {
      create: jest.Mock;
      findFirst: jest.Mock;
      findUnique: jest.Mock;
      count: jest.Mock;
      update: jest.Mock;
      upsert: jest.Mock;
    };
    groupInvitation: { create: jest.Mock; findUnique: jest.Mock; update: jest.Mock };
    user: { findUnique: jest.Mock; findFirst: jest.Mock };
    $transaction: jest.Mock;
  };
  let rbacService: { ensureSystemRolesAndPermissions: jest.Mock };
  let auditService: { log: jest.Mock };

  beforeEach(() => {
    prisma = {
      role: { findUnique: jest.fn() },
      group: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
      groupMembership: {
        create: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        count: jest.fn(),
        update: jest.fn(),
        upsert: jest.fn(),
      },
      groupInvitation: { create: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
      user: { findUnique: jest.fn(), findFirst: jest.fn() },
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma)),
    };

    rbacService = {
      ensureSystemRolesAndPermissions: jest.fn().mockResolvedValue(undefined),
    };
    auditService = {
      log: jest.fn().mockResolvedValue(undefined),
    };

    service = new GroupsService(
      prisma as unknown as PrismaService,
      rbacService as unknown as RbacService,
      auditService as unknown as AuditService,
    );
  });

  it('creates a group and assigns creator as OWNER', async () => {
    prisma.role.findUnique.mockResolvedValue({
      id: 'role-owner',
      code: 'OWNER',
      name: 'Group Owner',
      scope: RoleScope.GROUP,
    });
    prisma.group.findUnique.mockResolvedValue(null);
    prisma.group.create.mockResolvedValue({
      id: 'grp-1',
      name: 'Umoja Welfare',
      slug: 'umoja-welfare-abc123',
      currency: 'KES',
      status: GroupStatus.ACTIVE,
    });
    prisma.groupMembership.create.mockResolvedValue({ id: 'mem-1' });

    const result = await service.createGroup('user-1', { name: 'Umoja Welfare' });
    expect(result.currentUserRole.code).toBe('OWNER');
    expect(prisma.groupMembership.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          groupId: 'grp-1',
          userId: 'user-1',
          roleId: 'role-owner',
          status: GroupMembershipStatus.ACTIVE,
        }),
      }),
    );
  });

  it('prevents demoting or leaving as the last active OWNER', async () => {
    prisma.groupMembership.findFirst.mockResolvedValue({
      id: 'mem-owner',
      groupId: 'grp-1',
      userId: 'user-1',
      roleId: 'role-owner',
      status: GroupMembershipStatus.ACTIVE,
      role: { id: 'role-owner', code: 'OWNER', name: 'Group Owner' },
      user: { id: 'user-1', fullName: 'Owner', email: 'o@example.com' },
    });
    prisma.role.findUnique.mockResolvedValue({
      id: 'role-member',
      code: 'MEMBER',
      name: 'Member',
      scope: RoleScope.GROUP,
    });
    prisma.groupMembership.count.mockResolvedValue(1);

    const ownerCtx: ActiveGroupContext = {
      membershipId: 'mem-owner',
      groupId: 'grp-1',
      groupStatus: 'ACTIVE',
      roleId: 'role-owner',
      roleCode: 'OWNER',
      roleName: 'Group Owner',
      permissions: ['MANAGE_ROLES'],
    };

    await expect(
      service.changeMemberRole('grp-1', 'mem-owner', 'user-1', ownerCtx, { roleCode: 'MEMBER' }),
    ).rejects.toThrow(BadRequestException);

    prisma.groupMembership.findUnique.mockResolvedValue({
      id: 'mem-owner',
      groupId: 'grp-1',
      userId: 'user-1',
      status: GroupMembershipStatus.ACTIVE,
      role: { code: 'OWNER' },
    });

    await expect(service.leaveGroup('grp-1', 'user-1')).rejects.toThrow(BadRequestException);
  });

  it('blocks non-owners from assigning OWNER role', async () => {
    prisma.groupMembership.findFirst.mockResolvedValue({
      id: 'mem-2',
      groupId: 'grp-1',
      userId: 'user-2',
      roleId: 'role-member',
      status: GroupMembershipStatus.ACTIVE,
      role: { id: 'role-member', code: 'MEMBER', name: 'Member' },
      user: { id: 'user-2', fullName: 'Member', email: 'm@example.com' },
    });
    prisma.role.findUnique.mockResolvedValue({
      id: 'role-owner',
      code: 'OWNER',
      name: 'Group Owner',
      scope: RoleScope.GROUP,
    });

    const chairCtx: ActiveGroupContext = {
      membershipId: 'mem-chair',
      groupId: 'grp-1',
      groupStatus: 'ACTIVE',
      roleId: 'role-chair',
      roleCode: 'CHAIRPERSON',
      roleName: 'Chairperson',
      permissions: ['MANAGE_ROLES'],
    };

    await expect(
      service.changeMemberRole('grp-1', 'mem-2', 'user-chair', chairCtx, { roleCode: 'OWNER' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('allows recipient to accept a valid invitation and blocks non-recipient', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-2',
      email: 'invited@example.com',
      phone: null,
      emailVerifiedAt: new Date(),
    });
    prisma.groupInvitation.findUnique.mockResolvedValue({
      id: 'inv-1',
      groupId: 'grp-1',
      email: 'other@example.com',
      phone: null,
      roleId: 'role-treasurer',
      status: InvitationStatus.PENDING,
      expiresAt: new Date(Date.now() + 60_000),
      role: { id: 'role-treasurer', code: 'TREASURER', name: 'Treasurer' },
      group: { id: 'grp-1', status: GroupStatus.ACTIVE },
    });

    await expect(service.acceptInvitation('inv-1', 'user-2')).rejects.toThrow(ForbiddenException);

    prisma.groupInvitation.findUnique.mockResolvedValue({
      id: 'inv-1',
      groupId: 'grp-1',
      email: 'invited@example.com',
      phone: null,
      roleId: 'role-treasurer',
      status: InvitationStatus.PENDING,
      expiresAt: new Date(Date.now() + 60_000),
      role: { id: 'role-treasurer', code: 'TREASURER', name: 'Treasurer' },
      group: { id: 'grp-1', status: GroupStatus.ACTIVE },
    });
    prisma.groupMembership.upsert.mockResolvedValue({ id: 'mem-2' });

    const accepted = await service.acceptInvitation('inv-1', 'user-2');
    expect(accepted.role.code).toBe('TREASURER');
  });

  it('allows group owner to hold Chairperson, Treasurer, or Secretary position without losing ownership, and allows clearing position', async () => {
    const ownerCtx: ActiveGroupContext = {
      membershipId: 'gm-owner',
      groupId: 'grp-1',
      groupStatus: 'ACTIVE',
      roleId: 'role-owner',
      roleCode: 'OWNER',
      roleName: 'Group Owner',
      officialPosition: null,
      permissions: ['MANAGE_ROLES', 'MANAGE_GROUP'],
    };

    for (const pos of [OfficialPosition.CHAIRPERSON, OfficialPosition.TREASURER, OfficialPosition.SECRETARY]) {
      prisma.groupMembership.findFirst.mockResolvedValueOnce({
        id: 'gm-owner',
        groupId: 'grp-1',
        userId: 'user-owner',
        status: GroupMembershipStatus.ACTIVE,
        officialPosition: null,
        role: { id: 'role-owner', code: 'OWNER', name: 'Group Owner', scope: RoleScope.GROUP },
        user: { id: 'user-owner', fullName: 'Owner', email: 'owner@example.com' },
      });
      prisma.groupMembership.update.mockResolvedValueOnce({
        id: 'gm-owner',
        groupId: 'grp-1',
        userId: 'user-owner',
        status: GroupMembershipStatus.ACTIVE,
        officialPosition: pos,
        role: { id: 'role-owner', code: 'OWNER', name: 'Group Owner', scope: RoleScope.GROUP },
        user: { id: 'user-owner', fullName: 'Owner', email: 'owner@example.com', phone: null },
      });

      const updated = await service.updateMemberPosition('grp-1', 'gm-owner', 'user-owner', ownerCtx, {
        officialPosition: pos,
      });
      expect(updated.officialPosition).toBe(pos);
      expect(updated.isOwner).toBe(true);
      expect(updated.role.code).toBe('OWNER');
      expect(updated.status).toBe(GroupMembershipStatus.ACTIVE);
    }

    // Clearing officialPosition preserves OWNER role and ACTIVE membership
    prisma.groupMembership.findFirst.mockResolvedValueOnce({
      id: 'gm-owner',
      groupId: 'grp-1',
      userId: 'user-owner',
      status: GroupMembershipStatus.ACTIVE,
      officialPosition: OfficialPosition.SECRETARY,
      role: { id: 'role-owner', code: 'OWNER', name: 'Group Owner', scope: RoleScope.GROUP },
      user: { id: 'user-owner', fullName: 'Owner', email: 'owner@example.com' },
    });
    prisma.groupMembership.update.mockResolvedValueOnce({
      id: 'gm-owner',
      groupId: 'grp-1',
      userId: 'user-owner',
      status: GroupMembershipStatus.ACTIVE,
      officialPosition: null,
      role: { id: 'role-owner', code: 'OWNER', name: 'Group Owner', scope: RoleScope.GROUP },
      user: { id: 'user-owner', fullName: 'Owner', email: 'owner@example.com', phone: null },
    });

    const cleared = await service.updateMemberPosition('grp-1', 'gm-owner', 'user-owner', ownerCtx, {
      officialPosition: null,
    });
    expect(cleared.officialPosition).toBeNull();
    expect(cleared.isOwner).toBe(true);
    expect(cleared.role.code).toBe('OWNER');
    expect(cleared.status).toBe(GroupMembershipStatus.ACTIVE);
  });

  it('prevents non-owners from modifying the group owner official position', async () => {
    const chairCtx: ActiveGroupContext = {
      membershipId: 'gm-chair',
      groupId: 'grp-1',
      groupStatus: 'ACTIVE',
      roleId: 'role-chair',
      roleCode: 'CHAIRPERSON',
      roleName: 'Chairperson',
      officialPosition: OfficialPosition.CHAIRPERSON,
      permissions: ['MANAGE_ROLES'],
    };

    prisma.groupMembership.findFirst.mockResolvedValueOnce({
      id: 'gm-owner',
      groupId: 'grp-1',
      userId: 'user-owner',
      status: GroupMembershipStatus.ACTIVE,
      officialPosition: null,
      role: { id: 'role-owner', code: 'OWNER', name: 'Group Owner', scope: RoleScope.GROUP },
      user: { id: 'user-owner', fullName: 'Owner', email: 'owner@example.com' },
    });

    await expect(
      service.updateMemberPosition('grp-1', 'gm-owner', 'user-chair', chairCtx, {
        officialPosition: OfficialPosition.TREASURER,
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('prevents unverified users from creating groups, joining by code, or accepting invitations', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-unverified',
      email: 'unverified@example.com',
      phone: null,
      emailVerifiedAt: null,
    });

    await expect(
      service.createGroup('user-unverified', { name: 'Unverified Group' }),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      service.requestJoinByCode('user-unverified', { inviteCode: 'ABC123' }),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      service.acceptInvitation('inv-1', 'user-unverified'),
    ).rejects.toThrow(ForbiddenException);
  });
});
