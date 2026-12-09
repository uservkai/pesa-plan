import { Injectable } from '@nestjs/common';
import { AccountMembershipStatus, GroupMembershipStatus, OfficialPosition, RoleScope } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SYSTEM_PERMISSIONS, SYSTEM_ROLES } from './rbac.constants';

export interface ActiveGroupContext {
  membershipId: string;
  groupId: string;
  groupStatus: string;
  roleId: string;
  roleCode: string;
  roleName: string;
  officialPosition?: OfficialPosition | null;
  permissions: string[];
}

export interface ActiveAccountContext {
  membershipId: string;
  accountId: string;
  groupId: string;
  accountStatus: string;
  accountType: string;
  currency: string;
  roleId: string;
  roleCode: string;
  roleName: string;
  permissions: string[];
}

@Injectable()
export class RbacService {
  private seeded = false;

  constructor(private readonly prisma: PrismaService) {}

  async ensureSystemRolesAndPermissions(): Promise<void> {
    if (this.seeded) {
      return;
    }

    const [existingRoleCount, existingPermCount] = await Promise.all([
      this.prisma.role.count({ where: { isSystem: true } }),
      this.prisma.permission.count(),
    ]);

    if (existingRoleCount >= SYSTEM_ROLES.length && existingPermCount >= SYSTEM_PERMISSIONS.length) {
      this.seeded = true;
      return;
    }

    await this.prisma.permission.createMany({
      data: SYSTEM_PERMISSIONS.map((p) => ({
        code: p.code,
        description: p.description,
      })),
      skipDuplicates: true,
    });

    await this.prisma.role.createMany({
      data: SYSTEM_ROLES.map((r) => ({
        code: r.code,
        name: r.name,
        description: r.description,
        scope: r.scope,
        isSystem: true,
      })),
      skipDuplicates: true,
    });

    const [allPerms, allRoles] = await Promise.all([
      this.prisma.permission.findMany({ select: { id: true, code: true } }),
      this.prisma.role.findMany({ where: { isSystem: true }, select: { id: true, code: true } }),
    ]);
    const permByCode = new Map(allPerms.map((p) => [p.code, p.id]));
    const roleByCode = new Map(allRoles.map((r) => [r.code, r.id]));

    const rolePermissionPairs: Array<{ roleId: string; permissionId: string }> = [];
    for (const roleDef of SYSTEM_ROLES) {
      const roleId = roleByCode.get(roleDef.code);
      if (!roleId) continue;
      for (const permCode of roleDef.permissions) {
        const permissionId = permByCode.get(permCode);
        if (!permissionId) continue;
        rolePermissionPairs.push({ roleId, permissionId });
      }
    }

    if (rolePermissionPairs.length > 0) {
      await this.prisma.rolePermission.createMany({
        data: rolePermissionPairs,
        skipDuplicates: true,
      });
    }

    this.seeded = true;
  }

  async getActiveGroupContext(groupId: string, userId: string): Promise<ActiveGroupContext | null> {
    const membership = await this.prisma.groupMembership.findUnique({
      where: {
        groupId_userId: {
          groupId,
          userId,
        },
      },
      include: {
        group: {
          select: { status: true },
        },
        role: {
          include: {
            rolePermissions: {
              include: {
                permission: {
                  select: { code: true },
                },
              },
            },
          },
        },
      },
    });

    if (!membership || membership.status !== GroupMembershipStatus.ACTIVE) {
      return null;
    }

    return {
      membershipId: membership.id,
      groupId,
      groupStatus: membership.group.status,
      roleId: membership.role.id,
      roleCode: membership.role.code,
      roleName: membership.role.name,
      officialPosition: membership.officialPosition ?? null,
      permissions: membership.role.rolePermissions.map((rp) => rp.permission.code),
    };
  }

  async listGroupRoles() {
    await this.ensureSystemRolesAndPermissions();
    const roles = await this.prisma.role.findMany({
      where: { scope: RoleScope.GROUP },
      include: {
        rolePermissions: {
          include: {
            permission: {
              select: { code: true, description: true },
            },
          },
        },
      },
      orderBy: { name: 'asc' },
    });

    return roles.map((role) => ({
      id: role.id,
      code: role.code,
      name: role.name,
      description: role.description,
      scope: role.scope,
      permissions: role.rolePermissions.map((rp) => rp.permission.code),
    }));
  }

  /**
   * Prepared for Phase 4 account-level access restrictions:
   * Group membership alone does NOT grant access to every financial account.
   * Access requires an ACTIVE AccountMembership and respects AccountPermissionOverride.
   */
  async hasAccountPermission(
    financialAccountId: string,
    userId: string,
    permissionCode: string,
  ): Promise<boolean> {
    const context = await this.getActiveAccountContext(financialAccountId, userId);
    return Boolean(context && context.permissions.includes(permissionCode));
  }

  async getActiveAccountContext(
    financialAccountId: string,
    userId: string,
  ): Promise<ActiveAccountContext | null> {
    const account = await this.prisma.financialAccount.findUnique({
      where: { id: financialAccountId },
      select: {
        id: true,
        groupId: true,
        status: true,
        accountType: true,
        currency: true,
      },
    });
    if (!account) {
      return null;
    }

    const groupContext = await this.getActiveGroupContext(account.groupId, userId);
    if (!groupContext) {
      return null;
    }

    const accountMembership = await this.prisma.accountMembership.findUnique({
      where: {
        financialAccountId_userId: {
          financialAccountId,
          userId,
        },
      },
      include: {
        role: {
          include: {
            rolePermissions: {
              include: {
                permission: { select: { code: true } },
              },
            },
          },
        },
        permissionOverrides: {
          include: {
            permission: { select: { code: true } },
          },
        },
      },
    });

    if (accountMembership) {
      if (accountMembership.status !== AccountMembershipStatus.ACTIVE) {
        return null;
      }

      const effectivePermissions = new Set(
        accountMembership.role.rolePermissions.map((rp) => rp.permission.code),
      );
      for (const override of accountMembership.permissionOverrides) {
        if (override.granted) {
          effectivePermissions.add(override.permission.code);
        } else {
          effectivePermissions.delete(override.permission.code);
        }
      }

      return {
        membershipId: accountMembership.id,
        accountId: account.id,
        groupId: account.groupId,
        accountStatus: account.status,
        accountType: account.accountType,
        currency: account.currency,
        roleId: accountMembership.role.id,
        roleCode: accountMembership.role.code,
        roleName: accountMembership.role.name,
        permissions: Array.from(effectivePermissions),
      };
    }

    if (!groupContext.permissions.includes('VIEW_ACCOUNT')) {
      return null;
    }

    return {
      membershipId: groupContext.membershipId,
      accountId: account.id,
      groupId: account.groupId,
      accountStatus: account.status,
      accountType: account.accountType,
      currency: account.currency,
      roleId: groupContext.roleId,
      roleCode: groupContext.roleCode,
      roleName: groupContext.roleName,
      permissions: groupContext.permissions,
    };
  }

  async listAccountAssignableRoles() {
    await this.ensureSystemRolesAndPermissions();
    const roles = await this.prisma.role.findMany({
      where: {
        scope: { in: [RoleScope.ACCOUNT, RoleScope.GROUP] },
      },
      include: {
        rolePermissions: {
          include: {
            permission: { select: { code: true } },
          },
        },
      },
      orderBy: { name: 'asc' },
    });

    return roles.map((role) => ({
      id: role.id,
      code: role.code,
      name: role.name,
      description: role.description,
      scope: role.scope,
      permissions: role.rolePermissions.map((rp) => rp.permission.code),
    }));
  }
}
