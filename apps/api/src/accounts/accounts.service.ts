import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  AccountMembershipStatus,
  AccountStatus,
  ContributionVisibility,
  GroupMembershipStatus,
  Prisma,
  ReconciliationPolicy,
  RoleScope,
  TransactionStatus,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { LedgerService } from '../ledger/ledger.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { ActiveAccountContext, RbacService } from '../rbac/rbac.service';
import {
  AddAccountMemberDto,
  CreateAccountDto,
  DeactivateAccountDto,
  PermissionOverrideInputDto,
  ReopenAccountDto,
  UpdateAccountDto,
  UpdateAccountMemberDto,
} from './dto/accounts.dto';

@Injectable()
export class AccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly ledgerService: LedgerService,
    private readonly auditService: AuditService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) { }

  async createAccount(groupId: string, actorUserId: string, dto: CreateAccountDto) {
    await this.assertUserEmailVerified(actorUserId, 'creating a financial account');
    await this.rbacService.ensureSystemRolesAndPermissions();

    const [group, ownerRole] = await Promise.all([
      this.prisma.group.findUnique({ where: { id: groupId } }),
      this.prisma.role.findUnique({ where: { code: 'OWNER' } }),
    ]);

    if (!group) {
      throw new NotFoundException('Group not found.');
    }
    if (!ownerRole) {
      throw new Error('OWNER system role is missing.');
    }

    const status = dto.status ?? AccountStatus.ACTIVE;
    const currency = (dto.currency ?? group.currency).trim().toUpperCase();

    const account = await this.prisma.$transaction(
      async (tx) => {
        const created = await tx.financialAccount.create({
          data: {
            groupId,
            name: dto.name.trim(),
            accountType: dto.accountType,
            description: dto.description?.trim() || null,
            purpose: dto.purpose?.trim() || null,
            currency,
            status,
            contributionVisibility: dto.contributionVisibility ?? ContributionVisibility.TRANSPARENT,
            openingDate: status === AccountStatus.ACTIVE ? new Date() : null,
            createdById: actorUserId,
          },
        });

        await tx.accountConfiguration.create({
          data: {
            financialAccountId: created.id,
            reconciliationPolicy:
              dto.reconciliationPolicy ?? ReconciliationPolicy.EXTERNAL_RECONCILIATION_OPTIONAL,
          },
        });

        await tx.accountMembership.create({
          data: {
            financialAccountId: created.id,
            userId: actorUserId,
            roleId: ownerRole.id,
            status: AccountMembershipStatus.ACTIVE,
          },
        });

        await this.ledgerService.seedDefaultChartOfAccounts(created.id, tx);

        await this.auditService.log(
          {
            actorUserId,
            groupId,
            financialAccountId: created.id,
            action: 'ACCOUNT_CREATED',
            resourceType: 'FinancialAccount',
            resourceId: created.id,
            newValues: {
              name: created.name,
              accountType: created.accountType,
              currency: created.currency,
              status: created.status,
            },
          },
          tx,
        );

        return created;
      },
      { maxWait: 10000, timeout: 20000 },
    );

    return {
      ...account,
      recordedBalance: '0.00',
      currentUserRole: {
        id: ownerRole.id,
        code: ownerRole.code,
        name: ownerRole.name,
      },
    };
  }

  async listGroupAccounts(groupId: string, userId: string) {
    const groupMembership = await this.prisma.groupMembership.findUnique({
      where: {
        groupId_userId: { groupId, userId },
      },
      include: {
        role: {
          include: {
            rolePermissions: {
              include: { permission: { select: { code: true } } },
            },
          },
        },
      },
    });

    if (!groupMembership || groupMembership.status !== GroupMembershipStatus.ACTIVE) {
      return [];
    }

    const groupPermissions = groupMembership.role.rolePermissions.map((rp) => rp.permission.code);
    const canViewByGroupRole = groupPermissions.includes('VIEW_ACCOUNT');

    const accounts = await this.prisma.financialAccount.findMany({
      where: { groupId },
      include: {
        configuration: { select: { reconciliationPolicy: true } },
        _count: {
          select: {
            transactions: { where: { status: TransactionStatus.POSTED } },
            memberships: { where: { status: AccountMembershipStatus.ACTIVE } },
          },
        },
        memberships: {
          where: { userId },
          include: {
            role: {
              include: {
                rolePermissions: {
                  include: { permission: { select: { code: true } } },
                },
              },
            },
            permissionOverrides: {
              include: { permission: { select: { code: true } } },
            },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    const visibleAccounts = accounts.filter((account) => {
      const acctMembership = account.memberships[0];
      if (acctMembership) {
        return acctMembership.status === AccountMembershipStatus.ACTIVE;
      }
      return canViewByGroupRole;
    });

    const accountIds = visibleAccounts.map((a) => a.id);
    const balances = await this.ledgerService.getRecordedBalancesForAccounts(accountIds);

    return visibleAccounts.map((account) => {
      const acctMembership = account.memberships[0];
      let role = {
        id: groupMembership.role.id,
        code: groupMembership.role.code,
        name: groupMembership.role.name,
      };
      let permissions = groupPermissions;

      if (acctMembership) {
        const effectivePerms = new Set(
          acctMembership.role.rolePermissions.map((rp) => rp.permission.code),
        );
        for (const ov of acctMembership.permissionOverrides) {
          if (ov.granted) effectivePerms.add(ov.permission.code);
          else effectivePerms.delete(ov.permission.code);
        }
        role = {
          id: acctMembership.role.id,
          code: acctMembership.role.code,
          name: acctMembership.role.name,
        };
        permissions = Array.from(effectivePerms);
      }

      return {
        id: account.id,
        groupId: account.groupId,
        name: account.name,
        accountType: account.accountType,
        description: account.description,
        purpose: account.purpose,
        currency: account.currency,
        status: account.status,
        contributionVisibility: account.contributionVisibility,
        reconciliationPolicy:
          account.configuration?.reconciliationPolicy ??
          ReconciliationPolicy.EXTERNAL_RECONCILIATION_OPTIONAL,
        createdAt: account.createdAt,
        recordedBalance: balances.get(account.id) ?? '0.00',
        postedTransactionCount: account._count.transactions,
        memberCount: account._count.memberships,
        currentUserRole: role,
        permissions,
      };
    });
  }

  async getAccountDetails(accountId: string, context: ActiveAccountContext) {
    const [account, ledgerSummary] = await Promise.all([
      this.prisma.financialAccount.findUnique({
        where: { id: accountId },
        include: {
          configuration: true,
          closedBy: { select: { id: true, fullName: true, email: true } },
          reopenedBy: { select: { id: true, fullName: true, email: true } },
          _count: {
            select: {
              memberships: { where: { status: AccountMembershipStatus.ACTIVE } },
              transactions: { where: { status: TransactionStatus.POSTED } },
            },
          },
        },
      }),
      this.ledgerService.getAccountLedgerSummary(accountId),
    ]);

    if (!account) {
      throw new NotFoundException('Financial account not found.');
    }

    return {
      ...account,
      recordedBalance: ledgerSummary.recordedBalance,
      totalDebits: ledgerSummary.totalDebits,
      totalCredits: ledgerSummary.totalCredits,
      isLedgerBalanced: ledgerSummary.isBalanced,
      memberCount: account._count.memberships,
      postedTransactionCount: account._count.transactions,
      currentUserRole: {
        id: context.roleId,
        code: context.roleCode,
        name: context.roleName,
      },
      permissions: context.permissions,
    };
  }

  async updateAccount(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: UpdateAccountDto,
  ) {
    const existing = await this.prisma.financialAccount.findUnique({ where: { id: accountId } });
    if (!existing) {
      throw new NotFoundException('Financial account not found.');
    }
    if (existing.status === AccountStatus.CLOSED) {
      throw new BadRequestException('Closed financial accounts cannot be modified.');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.financialAccount.update({
        where: { id: accountId },
        data: {
          name: dto.name !== undefined ? dto.name.trim() : existing.name,
          description:
            dto.description !== undefined ? dto.description?.trim() || null : existing.description,
          purpose: dto.purpose !== undefined ? dto.purpose?.trim() || null : existing.purpose,
          contributionVisibility: dto.contributionVisibility ?? existing.contributionVisibility,
          status: dto.status ?? existing.status,
          openingDate:
            dto.status === AccountStatus.ACTIVE && !existing.openingDate
              ? new Date()
              : existing.openingDate,
        },
      });

      if (dto.reconciliationPolicy !== undefined) {
        await tx.accountConfiguration.upsert({
          where: { financialAccountId: accountId },
          create: {
            financialAccountId: accountId,
            reconciliationPolicy: dto.reconciliationPolicy,
          },
          update: {
            reconciliationPolicy: dto.reconciliationPolicy,
          },
        });
      }

      await this.auditService.log(
        {
          actorUserId,
          groupId: context.groupId,
          financialAccountId: accountId,
          action: 'ACCOUNT_UPDATED',
          resourceType: 'FinancialAccount',
          resourceId: accountId,
          previousValues: {
            name: existing.name,
            status: existing.status,
            contributionVisibility: existing.contributionVisibility,
          },
          newValues: {
            name: updated.name,
            status: updated.status,
            contributionVisibility: updated.contributionVisibility,
          },
        },
        tx,
      );

      return updated;
    });
  }

  async deactivateAccount(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: DeactivateAccountDto,
  ) {
    const existing = await this.prisma.financialAccount.findUnique({ where: { id: accountId } });
    if (!existing) {
      throw new NotFoundException('Financial account not found.');
    }

    const targetStatus = dto.status ?? AccountStatus.CLOSED;
    if (existing.status === targetStatus) {
      return existing;
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.financialAccount.update({
        where: { id: accountId },
        data: {
          status: targetStatus,
          closedById: targetStatus === AccountStatus.CLOSED ? actorUserId : existing.closedById,
          closedAt: targetStatus === AccountStatus.CLOSED ? new Date() : existing.closedAt,
          closingDate: targetStatus === AccountStatus.CLOSED ? new Date() : existing.closingDate,
        },
      });

      await this.auditService.log(
        {
          actorUserId,
          groupId: context.groupId,
          financialAccountId: accountId,
          action: 'ACCOUNT_DEACTIVATED',
          resourceType: 'FinancialAccount',
          resourceId: accountId,
          previousValues: { status: existing.status },
          newValues: { status: targetStatus },
        },
        tx,
      );

      if (this.notificationsService) {
        await this.notificationsService.notifyAccountMembers(
          accountId,
          {
            groupId: context.groupId,
            excludeUserId: actorUserId,
            type: targetStatus === AccountStatus.CLOSED ? 'ACCOUNT_CLOSED' : 'ACCOUNT_SUSPENDED',
            title:
              targetStatus === AccountStatus.CLOSED
                ? `Account Closed: ${existing.name}`
                : `Account Suspended: ${existing.name}`,
            message: `Financial account "${existing.name}" status changed from ${existing.status} to ${targetStatus}.`,
          },
          tx,
        );
      }

      return updated;
    });
  }

  async reopenAccount(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: ReopenAccountDto,
  ) {
    const existing = await this.prisma.financialAccount.findUnique({ where: { id: accountId } });
    if (!existing) {
      throw new NotFoundException('Financial account not found.');
    }
    if (existing.status !== AccountStatus.CLOSED) {
      throw new BadRequestException(
        `Only closed financial accounts can be reopened (current status: ${existing.status}).`,
      );
    }

    const reason = dto.reason.trim();
    if (reason.length < 5) {
      throw new BadRequestException('A reopening reason of at least 5 characters is required.');
    }

    const reopenedAt = new Date();
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.financialAccount.update({
        where: { id: accountId },
        data: {
          status: AccountStatus.ACTIVE,
          reopenedById: actorUserId,
          reopenedAt,
          lastReopenReason: reason,
          reopenCount: existing.reopenCount + 1,
          // Preserve closedById, closedAt, and closingDate for historical closure auditability.
        },
      });

      await this.auditService.log(
        {
          actorUserId,
          groupId: context.groupId,
          financialAccountId: accountId,
          action: 'ACCOUNT_REOPENED',
          resourceType: 'FinancialAccount',
          resourceId: accountId,
          previousValues: {
            status: existing.status,
            closedById: existing.closedById,
            closedAt: existing.closedAt,
          },
          newValues: {
            status: AccountStatus.ACTIVE,
            reopenedById: actorUserId,
            reopenedAt: reopenedAt.toISOString(),
            reason,
            reopenCount: updated.reopenCount,
          },
        },
        tx,
      );

      if (this.notificationsService) {
        await this.notificationsService.notifyAccountMembers(
          accountId,
          {
            groupId: context.groupId,
            excludeUserId: actorUserId,
            type: 'ACCOUNT_REOPENED',
            title: `Account Reopened: ${existing.name}`,
            message: `Financial account "${existing.name}" was reopened. Reason: ${reason}`,
          },
          tx,
        );
      }

      return updated;
    });
  }

  async deleteAccount(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
  ) {
    await this.prisma.$transaction(
      async (tx) => {
        // All checks run inside the transaction so they see the same snapshot as the delete.
        const existing = await tx.financialAccount.findUnique({ where: { id: accountId } });
        if (!existing) {
          throw new NotFoundException('Financial account not found.');
        }

        const journalCount = await tx.journalEntry.count({
          where: { financialAccountId: accountId },
        });
        const postedTxCount = await tx.financialTransaction.count({
          where: {
            financialAccountId: accountId,
            status: { in: [TransactionStatus.POSTED, TransactionStatus.REVERSED] },
          },
        });

        if (journalCount > 0 || postedTxCount > 0) {
          throw new BadRequestException(
            'Accounts with posted financial activity cannot be deleted. Deactivate or close the account instead.',
          );
        }

        await tx.transactionReference.deleteMany({
          where: { transaction: { financialAccountId: accountId } },
        });
        await tx.financialTransaction.deleteMany({ where: { financialAccountId: accountId } });
        await tx.ledgerAccount.deleteMany({ where: { financialAccountId: accountId } });

        // Preserve immutable audit trail while unlinking the deleted account FK
        await tx.auditLog.updateMany({
          where: { financialAccountId: accountId },
          data: { financialAccountId: null },
        });

        try {
          await tx.financialAccount.delete({ where: { id: accountId } });
        } catch (e) {
          if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025') {
            // Row vanished inside the transaction (cascade/trigger or concurrent delete)
            console.error(`[deleteAccount] P2025 for ${accountId}: row missing at delete time`);
            throw new NotFoundException('Financial account not found.');
          }
          throw e;
        }

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            action: 'ACCOUNT_DELETED',
            resourceType: 'FinancialAccount',
            resourceId: accountId,
            previousValues: { name: existing.name, accountType: existing.accountType },
          },
          tx,
        );
      },
      { maxWait: 10000, timeout: 20000 },
    );

    return { deleted: true, id: accountId };
  }

  async listAccountAuditLogs(
    accountId: string,
    options?: { limit?: number; offset?: number },
  ) {
    const take = Math.min(Math.max(options?.limit ?? 100, 1), 200);
    const skip = Math.max(options?.offset ?? 0, 0);
    return this.prisma.auditLog.findMany({
      where: { financialAccountId: accountId },
      include: {
        actor: { select: { id: true, fullName: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
      take,
      skip,
    });
  }

  async listAccountMembers(accountId: string) {
    const memberships = await this.prisma.accountMembership.findMany({
      where: {
        financialAccountId: accountId,
        status: { in: [AccountMembershipStatus.ACTIVE, AccountMembershipStatus.SUSPENDED] },
      },
      include: {
        user: { select: { id: true, fullName: true, email: true, phone: true } },
        role: { select: { id: true, code: true, name: true, scope: true } },
        permissionOverrides: {
          include: { permission: { select: { code: true } } },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return memberships.map((m) => ({
      id: m.id,
      financialAccountId: m.financialAccountId,
      userId: m.userId,
      status: m.status,
      createdAt: m.createdAt,
      user: m.user,
      role: m.role,
      permissionOverrides: m.permissionOverrides.map((ov) => ({
        permissionCode: ov.permission.code,
        granted: ov.granted,
      })),
    }));
  }

  async addAccountMember(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: AddAccountMemberDto,
  ) {
    await this.assertUserEmailVerified(dto.userId, 'participating in a financial account');
    await this.rbacService.ensureSystemRolesAndPermissions();

    // Prevent cross-group grants: target user MUST be an active member of this account's group
    const groupMember = await this.prisma.groupMembership.findUnique({
      where: { groupId_userId: { groupId: context.groupId, userId: dto.userId } },
    });
    if (!groupMember || groupMember.status !== GroupMembershipStatus.ACTIVE) {
      throw new BadRequestException(
        'Target user must be an active member of the parent group before receiving account access.',
      );
    }

    const role = await this.prisma.role.findUnique({ where: { code: dto.roleCode } });
    if (!role || role.scope === RoleScope.PLATFORM) {
      throw new BadRequestException('Invalid account role.');
    }
    if (role.code === 'OWNER' && context.roleCode !== 'OWNER') {
      throw new ForbiddenException('Only an account OWNER can assign the OWNER role.');
    }

    return this.prisma.$transaction(async (tx) => {
      const membership = await tx.accountMembership.upsert({
        where: { financialAccountId_userId: { financialAccountId: accountId, userId: dto.userId } },
        update: {
          roleId: role.id,
          status: AccountMembershipStatus.ACTIVE,
        },
        create: {
          financialAccountId: accountId,
          userId: dto.userId,
          roleId: role.id,
          status: AccountMembershipStatus.ACTIVE,
        },
      });

      if (dto.permissionOverrides) {
        await this.applyPermissionOverrides(tx, membership.id, dto.permissionOverrides);
      }

      await this.auditService.log(
        {
          actorUserId,
          groupId: context.groupId,
          financialAccountId: accountId,
          action: 'ACCOUNT_MEMBER_ADDED',
          resourceType: 'AccountMembership',
          resourceId: membership.id,
          newValues: { userId: dto.userId, roleCode: role.code },
        },
        tx,
      );

      return tx.accountMembership.findUnique({
        where: { id: membership.id },
        include: {
          user: { select: { id: true, fullName: true, email: true, phone: true } },
          role: { select: { id: true, code: true, name: true } },
          permissionOverrides: { include: { permission: { select: { code: true } } } },
        },
      });
    });
  }

  async updateAccountMember(
    accountId: string,
    memberId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: UpdateAccountMemberDto,
  ) {
    const existing = await this.prisma.accountMembership.findFirst({
      where: { id: memberId, financialAccountId: accountId },
      include: { role: true },
    });
    if (!existing) {
      throw new NotFoundException('Account membership not found.');
    }

    let nextRoleId = existing.roleId;
    let nextRoleCode = existing.role.code;

    if (dto.roleCode) {
      const role = await this.prisma.role.findUnique({ where: { code: dto.roleCode } });
      if (!role || role.scope === RoleScope.PLATFORM) {
        throw new BadRequestException('Invalid account role.');
      }
      if ((role.code === 'OWNER' || existing.role.code === 'OWNER') && context.roleCode !== 'OWNER') {
        throw new ForbiddenException('Only an account OWNER can assign or modify the OWNER role.');
      }
      nextRoleId = role.id;
      nextRoleCode = role.code;
    }

    return this.prisma.$transaction(async (tx) => {
      if (
        existing.role.code === 'OWNER' &&
        (nextRoleCode !== 'OWNER' || dto.status === AccountMembershipStatus.SUSPENDED)
      ) {
        const ownerCount = await tx.accountMembership.count({
          where: {
            financialAccountId: accountId,
            status: AccountMembershipStatus.ACTIVE,
            role: { code: 'OWNER' },
          },
        });
        if (ownerCount <= 1) {
          throw new BadRequestException('Cannot demote or suspend the last active account owner.');
        }
      }

      await tx.accountMembership.update({
        where: { id: existing.id },
        data: {
          roleId: nextRoleId,
          status: dto.status ?? existing.status,
        },
      });

      if (dto.permissionOverrides) {
        await this.applyPermissionOverrides(tx, existing.id, dto.permissionOverrides);
      }

      await this.auditService.log(
        {
          actorUserId,
          groupId: context.groupId,
          financialAccountId: accountId,
          action: 'ACCOUNT_MEMBER_UPDATED',
          resourceType: 'AccountMembership',
          resourceId: existing.id,
          previousValues: { roleCode: existing.role.code, status: existing.status },
          newValues: { roleCode: nextRoleCode, status: dto.status ?? existing.status },
        },
        tx,
      );

      return tx.accountMembership.findUnique({
        where: { id: existing.id },
        include: {
          user: { select: { id: true, fullName: true, email: true, phone: true } },
          role: { select: { id: true, code: true, name: true } },
          permissionOverrides: { include: { permission: { select: { code: true } } } },
        },
      });
    });
  }

  async removeAccountMember(
    accountId: string,
    memberId: string,
    actorUserId: string,
    context: ActiveAccountContext,
  ) {
    const existing = await this.prisma.accountMembership.findFirst({
      where: { id: memberId, financialAccountId: accountId },
      include: { role: true },
    });
    if (!existing || existing.status === AccountMembershipStatus.REMOVED) {
      throw new NotFoundException('Active account membership not found.');
    }

    if (existing.role.code === 'OWNER' && context.roleCode !== 'OWNER') {
      throw new ForbiddenException('Only an account OWNER can remove another OWNER.');
    }

    return this.prisma.$transaction(async (tx) => {
      if (existing.role.code === 'OWNER') {
        const ownerCount = await tx.accountMembership.count({
          where: {
            financialAccountId: accountId,
            status: AccountMembershipStatus.ACTIVE,
            role: { code: 'OWNER' },
          },
        });
        if (ownerCount <= 1) {
          throw new BadRequestException('Cannot remove the last active account owner.');
        }
      }

      const updated = await tx.accountMembership.update({
        where: { id: existing.id },
        data: { status: AccountMembershipStatus.REMOVED },
      });

      await this.auditService.log(
        {
          actorUserId,
          groupId: context.groupId,
          financialAccountId: accountId,
          action: 'ACCOUNT_MEMBER_REMOVED',
          resourceType: 'AccountMembership',
          resourceId: existing.id,
          metadata: { targetUserId: existing.userId },
        },
        tx,
      );

      return { id: updated.id, status: updated.status };
    });
  }

  private async assertUserEmailVerified(userId: string, actionLabel: string): Promise<void> {
    if (!this.prisma.user?.findUnique) {
      return;
    }
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, emailVerifiedAt: true },
    });
    if (user && !user.emailVerifiedAt) {
      throw new ForbiddenException(`Email verification is required before ${actionLabel}.`);
    }
  }

  private async applyPermissionOverrides(
    tx: Prisma.TransactionClient,
    accountMembershipId: string,
    overrides: PermissionOverrideInputDto[],
  ): Promise<void> {
    await tx.accountPermissionOverride.deleteMany({
      where: { accountMembershipId },
    });

    if (overrides.length === 0) return;

    const codes = Array.from(new Set(overrides.map((o) => o.permissionCode)));
    const perms = await tx.permission.findMany({
      where: { code: { in: codes } },
      select: { id: true, code: true },
    });
    const permByCode = new Map(perms.map((p) => [p.code, p.id]));

    const records: Array<{ accountMembershipId: string; permissionId: string; granted: boolean }> = [];
    for (const ov of overrides) {
      const permissionId = permByCode.get(ov.permissionCode);
      if (!permissionId) {
        throw new BadRequestException(`Unknown permission code: ${ov.permissionCode}`);
      }
      records.push({ accountMembershipId, permissionId, granted: ov.granted });
    }

    await tx.accountPermissionOverride.createMany({ data: records });
  }
}