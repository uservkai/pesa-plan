import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  GroupMembershipStatus,
  GroupStatus,
  InvitationStatus,
  MembershipRequestStatus,
  RoleScope,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { ActiveGroupContext, RbacService } from '../rbac/rbac.service';
import {
  ChangeMemberRoleDto,
  CreateGroupDto,
  CreateInvitationDto,
  JoinByCodeDto,
  ReviewMembershipRequestDto,
  TransferOwnershipDto,
  UpdateGroupDto,
  UpdateMemberPositionDto,
} from './dto/groups.dto';

@Injectable()
export class GroupsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly auditService: AuditService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  async createGroup(userId: string, dto: CreateGroupDto) {
    await this.assertUserEmailVerified(userId, 'creating a group');
    await this.rbacService.ensureSystemRolesAndPermissions();
    const ownerRole = await this.prisma.role.findUnique({ where: { code: 'OWNER' } });
    if (!ownerRole || ownerRole.scope !== RoleScope.GROUP) {
      throw new Error('OWNER system role is not configured.');
    }

    const slug = await this.generateUniqueSlug(dto.name);

    const created = await this.prisma.$transaction(async (tx) => {
      const group = await tx.group.create({
        data: {
          name: dto.name.trim(),
          slug,
          description: dto.description?.trim() || null,
          category: dto.category?.trim() || null,
          country: (dto.country ?? 'KE').trim().toUpperCase(),
          currency: (dto.currency ?? 'KES').trim().toUpperCase(),
          contactEmail: dto.contactEmail?.trim().toLowerCase() || null,
          contactPhone: dto.contactPhone?.trim() || null,
          registrationNumber: dto.registrationNumber?.trim() || null,
          status: GroupStatus.ACTIVE,
          createdById: userId,
        },
      });

      const membership = await tx.groupMembership.create({
        data: {
          groupId: group.id,
          userId,
          roleId: ownerRole.id,
          status: GroupMembershipStatus.ACTIVE,
          joinedAt: new Date(),
        },
      });

      await this.auditService.log(
        {
          actorUserId: userId,
          groupId: group.id,
          action: 'GROUP_CREATED',
          resourceType: 'Group',
          resourceId: group.id,
          newValues: { name: group.name, slug: group.slug, currency: group.currency },
        },
        tx,
      );

      return { group, membership };
    });

    return {
      ...created.group,
      currentUserRole: {
        id: ownerRole.id,
        code: ownerRole.code,
        name: ownerRole.name,
      },
      membershipId: created.membership.id,
    };
  }

  async listMyGroups(userId: string) {
    const memberships = await this.prisma.groupMembership.findMany({
      where: {
        userId,
        status: GroupMembershipStatus.ACTIVE,
      },
      include: {
        group: {
          include: {
            _count: {
              select: {
                memberships: { where: { status: GroupMembershipStatus.ACTIVE } },
              },
            },
          },
        },
        role: {
          include: {
            rolePermissions: {
              include: { permission: { select: { code: true } } },
            },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return memberships.map((m) => ({
      id: m.group.id,
      name: m.group.name,
      slug: m.group.slug,
      description: m.group.description,
      category: m.group.category,
      country: m.group.country,
      currency: m.group.currency,
      contactEmail: m.group.contactEmail,
      contactPhone: m.group.contactPhone,
      registrationNumber: m.group.registrationNumber,
      status: m.group.status,
      createdAt: m.group.createdAt,
      memberCount: m.group._count.memberships,
      currentUserRole: {
        id: m.role.id,
        code: m.role.code,
        name: m.role.name,
      },
      officialPosition: m.officialPosition ?? null,
      isOwner: m.role.code === 'OWNER',
      permissions: m.role.rolePermissions.map((rp) => rp.permission.code),
    }));
  }

  async getGroupDetails(groupId: string, context: ActiveGroupContext) {
    const group = await this.prisma.group.findUnique({
      where: { id: groupId },
      include: {
        _count: {
          select: {
            memberships: { where: { status: GroupMembershipStatus.ACTIVE } },
          },
        },
      },
    });

    if (!group) {
      throw new NotFoundException('Group not found.');
    }

    return {
      id: group.id,
      name: group.name,
      slug: group.slug,
      description: group.description,
      category: group.category,
      country: group.country,
      currency: group.currency,
      contactEmail: group.contactEmail,
      contactPhone: group.contactPhone,
      registrationNumber: group.registrationNumber,
      status: group.status,
      createdById: group.createdById,
      createdAt: group.createdAt,
      updatedAt: group.updatedAt,
      memberCount: group._count.memberships,
      currentUserRole: {
        id: context.roleId,
        code: context.roleCode,
        name: context.roleName,
      },
      officialPosition: context.officialPosition ?? null,
      isOwner: context.roleCode === 'OWNER',
      permissions: context.permissions,
    };
  }

  async updateGroup(groupId: string, userId: string, dto: UpdateGroupDto) {
    const existing = await this.prisma.group.findUnique({ where: { id: groupId } });
    if (!existing) {
      throw new NotFoundException('Group not found.');
    }
    if (existing.status === GroupStatus.ARCHIVED) {
      throw new BadRequestException('Archived groups cannot be modified.');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.group.update({
        where: { id: groupId },
        data: {
          name: dto.name !== undefined ? dto.name.trim() : existing.name,
          description:
            dto.description !== undefined ? dto.description?.trim() || null : existing.description,
          category: dto.category !== undefined ? dto.category?.trim() || null : existing.category,
          country: dto.country !== undefined ? dto.country.trim().toUpperCase() : existing.country,
          currency:
            dto.currency !== undefined ? dto.currency.trim().toUpperCase() : existing.currency,
          contactEmail:
            dto.contactEmail !== undefined
              ? dto.contactEmail?.trim().toLowerCase() || null
              : existing.contactEmail,
          contactPhone:
            dto.contactPhone !== undefined
              ? dto.contactPhone?.trim() || null
              : existing.contactPhone,
          registrationNumber:
            dto.registrationNumber !== undefined
              ? dto.registrationNumber?.trim() || null
              : existing.registrationNumber,
        },
      });

      await this.auditService.log(
        {
          actorUserId: userId,
          groupId,
          action: 'GROUP_UPDATED',
          resourceType: 'Group',
          resourceId: groupId,
          previousValues: {
            name: existing.name,
            description: existing.description,
            category: existing.category,
            currency: existing.currency,
          },
          newValues: {
            name: updated.name,
            description: updated.description,
            category: updated.category,
            currency: updated.currency,
          },
        },
        tx,
      );

      return updated;
    });
  }

  async archiveGroup(groupId: string, userId: string) {
    const existing = await this.prisma.group.findUnique({ where: { id: groupId } });
    if (!existing) {
      throw new NotFoundException('Group not found.');
    }
    if (existing.status === GroupStatus.ARCHIVED) {
      return existing;
    }

    return this.prisma.$transaction(async (tx) => {
      const archived = await tx.group.update({
        where: { id: groupId },
        data: { status: GroupStatus.ARCHIVED },
      });

      await this.auditService.log(
        {
          actorUserId: userId,
          groupId,
          action: 'GROUP_ARCHIVED',
          resourceType: 'Group',
          resourceId: groupId,
          previousValues: { status: existing.status },
          newValues: { status: GroupStatus.ARCHIVED },
        },
        tx,
      );

      return archived;
    });
  }

  async switchGroup(groupId: string, userId: string, context: ActiveGroupContext) {
    const details = await this.getGroupDetails(groupId, context);
    await this.auditService.log({
      actorUserId: userId,
      groupId,
      action: 'GROUP_SWITCHED',
      resourceType: 'Group',
      resourceId: groupId,
    });
    return details;
  }

  async listMembers(groupId: string) {
    const memberships = await this.prisma.groupMembership.findMany({
      where: {
        groupId,
        status: {
          in: [GroupMembershipStatus.ACTIVE, GroupMembershipStatus.SUSPENDED],
        },
      },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            status: true,
          },
        },
        role: {
          select: {
            id: true,
            code: true,
            name: true,
            scope: true,
          },
        },
      },
      orderBy: [{ joinedAt: 'asc' }, { createdAt: 'asc' }],
    });

    return memberships.map((m) => ({
      id: m.id,
      groupId: m.groupId,
      userId: m.userId,
      status: m.status,
      joinedAt: m.joinedAt,
      officialPosition: m.officialPosition ?? null,
      isOwner: m.role.code === 'OWNER',
      user: m.user,
      role: m.role,
    }));
  }

  async changeMemberRole(
    groupId: string,
    targetMembershipId: string,
    actorUserId: string,
    actorContext: ActiveGroupContext,
    dto: ChangeMemberRoleDto,
  ) {
    await this.rbacService.ensureSystemRolesAndPermissions();

    const targetMembership = await this.prisma.groupMembership.findFirst({
      where: { id: targetMembershipId, groupId },
      include: { role: true, user: { select: { id: true, fullName: true, email: true } } },
    });

    if (!targetMembership || targetMembership.status !== GroupMembershipStatus.ACTIVE) {
      throw new NotFoundException('Active group membership not found.');
    }

    const newRole = await this.prisma.role.findUnique({ where: { code: dto.roleCode } });
    if (!newRole || newRole.scope !== RoleScope.GROUP) {
      throw new BadRequestException('Invalid group role.');
    }

    // Privilege escalation guard: only OWNER can assign OWNER or modify an OWNER's role
    if (
      (newRole.code === 'OWNER' || targetMembership.role.code === 'OWNER') &&
      actorContext.roleCode !== 'OWNER'
    ) {
      throw new ForbiddenException('Only a group owner can assign or modify the OWNER role.');
    }

    if (targetMembership.roleId === newRole.id) {
      return {
        id: targetMembership.id,
        userId: targetMembership.userId,
        role: { id: newRole.id, code: newRole.code, name: newRole.name },
      };
    }

    return this.prisma.$transaction(async (tx) => {
      // Last-owner protection inside transaction
      if (targetMembership.role.code === 'OWNER' && newRole.code !== 'OWNER') {
        const activeOwnerCount = await tx.groupMembership.count({
          where: {
            groupId,
            status: GroupMembershipStatus.ACTIVE,
            role: { code: 'OWNER' },
          },
        });

        if (activeOwnerCount <= 1) {
          throw new BadRequestException(
            'Cannot demote the last active group owner. Transfer ownership to another active member first.',
          );
        }
      }

      const updated = await tx.groupMembership.update({
        where: { id: targetMembership.id },
        data: { roleId: newRole.id },
        include: {
          user: { select: { id: true, fullName: true, email: true, phone: true } },
          role: { select: { id: true, code: true, name: true, scope: true } },
        },
      });

      await this.auditService.log(
        {
          actorUserId,
          groupId,
          action: 'GROUP_MEMBER_ROLE_CHANGED',
          resourceType: 'GroupMembership',
          resourceId: targetMembership.id,
          previousValues: { roleCode: targetMembership.role.code },
          newValues: { roleCode: newRole.code },
          metadata: { targetUserId: targetMembership.userId },
        },
        tx,
      );

      return updated;
    });
  }

  async updateMemberPosition(
    groupId: string,
    targetMembershipId: string,
    actorUserId: string,
    actorContext: ActiveGroupContext,
    dto: UpdateMemberPositionDto,
  ) {
    const targetMembership = await this.prisma.groupMembership.findFirst({
      where: { id: targetMembershipId, groupId },
      include: { role: true, user: { select: { id: true, fullName: true, email: true } } },
    });

    if (!targetMembership || targetMembership.status !== GroupMembershipStatus.ACTIVE) {
      throw new NotFoundException('Active group membership not found.');
    }

    if (targetMembership.role.code === 'OWNER' && actorContext.roleCode !== 'OWNER') {
      throw new ForbiddenException(
        "Only a group owner can assign or modify the group owner's official position.",
      );
    }

    const nextPosition = dto.officialPosition ?? null;
    if ((targetMembership.officialPosition ?? null) === nextPosition) {
      return {
        id: targetMembership.id,
        groupId: targetMembership.groupId,
        userId: targetMembership.userId,
        status: targetMembership.status,
        officialPosition: nextPosition,
        isOwner: targetMembership.role.code === 'OWNER',
        user: targetMembership.user,
        role: {
          id: targetMembership.role.id,
          code: targetMembership.role.code,
          name: targetMembership.role.name,
          scope: targetMembership.role.scope,
        },
      };
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.groupMembership.update({
        where: { id: targetMembership.id },
        data: { officialPosition: nextPosition },
        include: {
          user: { select: { id: true, fullName: true, email: true, phone: true } },
          role: { select: { id: true, code: true, name: true, scope: true } },
        },
      });

      await this.auditService.log(
        {
          actorUserId,
          groupId,
          action: 'GROUP_MEMBER_POSITION_UPDATED',
          resourceType: 'GroupMembership',
          resourceId: targetMembership.id,
          previousValues: { officialPosition: targetMembership.officialPosition ?? null },
          newValues: { officialPosition: nextPosition },
          metadata: {
            targetUserId: targetMembership.userId,
            roleCode: targetMembership.role.code,
          },
        },
        tx,
      );

      return {
        ...updated,
        officialPosition: updated.officialPosition ?? null,
        isOwner: updated.role.code === 'OWNER',
      };
    });
  }

  async transferOwnership(groupId: string, actorUserId: string, dto: TransferOwnershipDto) {
    if (dto.targetUserId === actorUserId) {
      throw new BadRequestException('You are already an owner of this group.');
    }

    await this.rbacService.ensureSystemRolesAndPermissions();

    const ownerRole = await this.prisma.role.findUnique({ where: { code: 'OWNER' } });
    const fallbackCode = dto.newRoleForPreviousOwner ?? 'CHAIRPERSON';
    const fallbackRole = await this.prisma.role.findUnique({ where: { code: fallbackCode } });

    if (!ownerRole || !fallbackRole || fallbackRole.scope !== RoleScope.GROUP) {
      throw new BadRequestException('Invalid role configuration for ownership transfer.');
    }

    return this.prisma.$transaction(async (tx) => {
      const currentOwnerMembership = await tx.groupMembership.findUnique({
        where: { groupId_userId: { groupId, userId: actorUserId } },
        include: { role: true },
      });

      if (
        !currentOwnerMembership ||
        currentOwnerMembership.status !== GroupMembershipStatus.ACTIVE ||
        currentOwnerMembership.role.code !== 'OWNER'
      ) {
        throw new ForbiddenException('Only an active group owner can transfer ownership.');
      }

      const targetMembership = await tx.groupMembership.findUnique({
        where: { groupId_userId: { groupId, userId: dto.targetUserId } },
        include: { role: true },
      });

      if (!targetMembership || targetMembership.status !== GroupMembershipStatus.ACTIVE) {
        throw new NotFoundException('Target user must be an active member of this group.');
      }

      await tx.groupMembership.update({
        where: { id: targetMembership.id },
        data: { roleId: ownerRole.id },
      });

      await tx.groupMembership.update({
        where: { id: currentOwnerMembership.id },
        data: { roleId: fallbackRole.id },
      });

      await this.auditService.log(
        {
          actorUserId,
          groupId,
          action: 'GROUP_OWNERSHIP_TRANSFERRED',
          resourceType: 'Group',
          resourceId: groupId,
          previousValues: { ownerUserId: actorUserId },
          newValues: {
            ownerUserId: dto.targetUserId,
            previousOwnerNewRole: fallbackRole.code,
          },
        },
        tx,
      );

      return {
        success: true,
        newOwnerUserId: dto.targetUserId,
        previousOwnerRole: fallbackRole.code,
      };
    });
  }

  async removeMember(
    groupId: string,
    targetMembershipId: string,
    actorUserId: string,
    actorContext: ActiveGroupContext,
  ) {
    const targetMembership = await this.prisma.groupMembership.findFirst({
      where: { id: targetMembershipId, groupId },
      include: { role: true },
    });

    if (!targetMembership || targetMembership.status !== GroupMembershipStatus.ACTIVE) {
      throw new NotFoundException('Active group membership not found.');
    }

    if (targetMembership.role.code === 'OWNER' && actorContext.roleCode !== 'OWNER') {
      throw new ForbiddenException('Only a group owner can remove another owner.');
    }

    return this.prisma.$transaction(async (tx) => {
      if (targetMembership.role.code === 'OWNER') {
        const activeOwnerCount = await tx.groupMembership.count({
          where: {
            groupId,
            status: GroupMembershipStatus.ACTIVE,
            role: { code: 'OWNER' },
          },
        });
        if (activeOwnerCount <= 1) {
          throw new BadRequestException(
            'Cannot remove the last active group owner. Transfer ownership first.',
          );
        }
      }

      const updated = await tx.groupMembership.update({
        where: { id: targetMembership.id },
        data: {
          status: GroupMembershipStatus.REMOVED,
          leftAt: new Date(),
        },
      });

      await this.auditService.log(
        {
          actorUserId,
          groupId,
          action: 'GROUP_MEMBER_REMOVED',
          resourceType: 'GroupMembership',
          resourceId: targetMembership.id,
          previousValues: { status: targetMembership.status, roleCode: targetMembership.role.code },
          newValues: { status: GroupMembershipStatus.REMOVED },
          metadata: { targetUserId: targetMembership.userId },
        },
        tx,
      );

      return { id: updated.id, status: updated.status, leftAt: updated.leftAt };
    });
  }

  async leaveGroup(groupId: string, userId: string) {
    return this.prisma.$transaction(async (tx) => {
      const membership = await tx.groupMembership.findUnique({
        where: { groupId_userId: { groupId, userId } },
        include: { role: true },
      });

      if (!membership || membership.status !== GroupMembershipStatus.ACTIVE) {
        throw new NotFoundException('Active group membership not found.');
      }

      if (membership.role.code === 'OWNER') {
        const activeOwnerCount = await tx.groupMembership.count({
          where: {
            groupId,
            status: GroupMembershipStatus.ACTIVE,
            role: { code: 'OWNER' },
          },
        });

        if (activeOwnerCount <= 1) {
          throw new BadRequestException(
            'The last active group owner cannot leave without transferring ownership first.',
          );
        }
      }

      const updated = await tx.groupMembership.update({
        where: { id: membership.id },
        data: {
          status: GroupMembershipStatus.LEFT,
          leftAt: new Date(),
        },
      });

      await this.auditService.log(
        {
          actorUserId: userId,
          groupId,
          action: 'GROUP_MEMBER_LEFT',
          resourceType: 'GroupMembership',
          resourceId: membership.id,
          previousValues: { status: membership.status },
          newValues: { status: GroupMembershipStatus.LEFT },
        },
        tx,
      );

      return { id: updated.id, status: updated.status, leftAt: updated.leftAt };
    });
  }

  async createInvitation(
    groupId: string,
    actorUserId: string,
    actorContext: ActiveGroupContext,
    dto: CreateInvitationDto,
  ) {
    const email = dto.email?.trim().toLowerCase() || null;
    const phone = dto.phone?.trim() || null;

    if (!email && !phone) {
      throw new BadRequestException('Either email or phone must be provided for an invitation.');
    }

    await this.rbacService.ensureSystemRolesAndPermissions();
    const role = await this.prisma.role.findUnique({ where: { code: dto.roleCode } });
    if (!role || role.scope !== RoleScope.GROUP) {
      throw new BadRequestException('Invalid group role for invitation.');
    }

    if (role.code === 'OWNER' && actorContext.roleCode !== 'OWNER') {
      throw new ForbiddenException('Only a group owner can invite another owner.');
    }

    // Check if matching user is already an active member
    const existingUser = await this.prisma.user.findFirst({
      where: {
        OR: [
          ...(email ? [{ email }] : []),
          ...(phone ? [{ phone }] : []),
        ],
      },
    });

    if (existingUser) {
      const existingMembership = await this.prisma.groupMembership.findUnique({
        where: { groupId_userId: { groupId, userId: existingUser.id } },
      });
      if (existingMembership && existingMembership.status === GroupMembershipStatus.ACTIVE) {
        throw new ConflictException('This user is already an active member of the group.');
      }
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const inviteCode = this.generateInviteCode();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const invitation = await this.prisma.$transaction(async (tx) => {
      const created = await tx.groupInvitation.create({
        data: {
          groupId,
          invitedById: actorUserId,
          email,
          phone,
          roleId: role.id,
          tokenHash,
          inviteCode,
          status: InvitationStatus.PENDING,
          expiresAt,
        },
        include: {
          role: { select: { id: true, code: true, name: true } },
          group: { select: { id: true, name: true } },
        },
      });

      await this.auditService.log(
        {
          actorUserId,
          groupId,
          action: 'GROUP_INVITATION_CREATED',
          resourceType: 'GroupInvitation',
          resourceId: created.id,
          newValues: { email, phone, roleCode: role.code },
        },
        tx,
      );

      if (this.notificationsService && existingUser && existingUser.id !== actorUserId) {
        await this.notificationsService.create(
          {
            userId: existingUser.id,
            groupId,
            type: 'GROUP_INVITATION',
            title: `Group Invitation: ${created.group.name}`,
            message: `You have been invited to join ${created.group.name} as ${created.role.name}.`,
            metadata: { invitationId: created.id, inviteCode: created.inviteCode },
          },
          tx,
        );
      }

      return created;
    });

    return {
      id: invitation.id,
      groupId: invitation.groupId,
      email: invitation.email,
      phone: invitation.phone,
      inviteCode: invitation.inviteCode,
      status: invitation.status,
      expiresAt: invitation.expiresAt,
      createdAt: invitation.createdAt,
      role: invitation.role,
      group: invitation.group,
    };
  }

  async listGroupInvitations(groupId: string) {
    const invitations = await this.prisma.groupInvitation.findMany({
      where: { groupId },
      include: {
        role: { select: { id: true, code: true, name: true } },
        invitedBy: { select: { id: true, fullName: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return invitations.map((inv) => ({
      id: inv.id,
      groupId: inv.groupId,
      email: inv.email,
      phone: inv.phone,
      inviteCode: inv.inviteCode,
      status: inv.status,
      expiresAt: inv.expiresAt,
      respondedAt: inv.respondedAt,
      createdAt: inv.createdAt,
      role: inv.role,
      invitedBy: inv.invitedBy,
    }));
  }

  async revokeInvitation(groupId: string, invitationId: string, actorUserId: string) {
    const invitation = await this.prisma.groupInvitation.findFirst({
      where: { id: invitationId, groupId },
    });

    if (!invitation) {
      throw new NotFoundException('Invitation not found.');
    }

    if (invitation.status !== InvitationStatus.PENDING) {
      throw new BadRequestException('Only pending invitations can be revoked.');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.groupInvitation.update({
        where: { id: invitation.id },
        data: { status: InvitationStatus.REVOKED, respondedAt: new Date() },
      });

      await this.auditService.log(
        {
          actorUserId,
          groupId,
          action: 'GROUP_INVITATION_REVOKED',
          resourceType: 'GroupInvitation',
          resourceId: invitation.id,
        },
        tx,
      );

      return { id: updated.id, status: updated.status };
    });
  }

  async acceptInvitation(invitationId: string, userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, phone: true, emailVerifiedAt: true },
    });

    if (!user) {
      throw new NotFoundException('User not found.');
    }

    if (!user.emailVerifiedAt) {
      throw new ForbiddenException(
        'Email verification is required before accepting group invitations.',
      );
    }

    const invitation = await this.prisma.groupInvitation.findUnique({
      where: { id: invitationId },
      include: { role: true, group: true },
    });

    if (!invitation) {
      throw new NotFoundException('Invitation not found.');
    }

    this.assertInvitationBelongsToUser(invitation, user);

    if (invitation.status !== InvitationStatus.PENDING) {
      throw new BadRequestException(`Invitation is already ${invitation.status.toLowerCase()}.`);
    }

    if (invitation.expiresAt <= new Date()) {
      await this.prisma.groupInvitation.update({
        where: { id: invitation.id },
        data: { status: InvitationStatus.EXPIRED },
      });
      throw new BadRequestException('This invitation has expired.');
    }

    if (invitation.group.status !== GroupStatus.ACTIVE) {
      throw new BadRequestException('This group is no longer active.');
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.groupInvitation.update({
        where: { id: invitation.id },
        data: { status: InvitationStatus.ACCEPTED, respondedAt: new Date() },
      });

      const membership = await tx.groupMembership.upsert({
        where: { groupId_userId: { groupId: invitation.groupId, userId } },
        update: {
          roleId: invitation.roleId,
          status: GroupMembershipStatus.ACTIVE,
          joinedAt: new Date(),
          leftAt: null,
        },
        create: {
          groupId: invitation.groupId,
          userId,
          roleId: invitation.roleId,
          status: GroupMembershipStatus.ACTIVE,
          joinedAt: new Date(),
        },
      });

      await this.auditService.log(
        {
          actorUserId: userId,
          groupId: invitation.groupId,
          action: 'GROUP_INVITATION_ACCEPTED',
          resourceType: 'GroupMembership',
          resourceId: membership.id,
          newValues: { roleCode: invitation.role.code, invitationId: invitation.id },
        },
        tx,
      );

      return {
        membershipId: membership.id,
        groupId: invitation.groupId,
        role: {
          id: invitation.role.id,
          code: invitation.role.code,
          name: invitation.role.name,
        },
      };
    });
  }

  async rejectInvitation(invitationId: string, userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, phone: true },
    });

    if (!user) {
      throw new NotFoundException('User not found.');
    }

    const invitation = await this.prisma.groupInvitation.findUnique({
      where: { id: invitationId },
    });

    if (!invitation) {
      throw new NotFoundException('Invitation not found.');
    }

    this.assertInvitationBelongsToUser(invitation, user);

    if (invitation.status !== InvitationStatus.PENDING) {
      throw new BadRequestException(`Invitation is already ${invitation.status.toLowerCase()}.`);
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.groupInvitation.update({
        where: { id: invitation.id },
        data: { status: InvitationStatus.REJECTED, respondedAt: new Date() },
      });

      await this.auditService.log(
        {
          actorUserId: userId,
          groupId: invitation.groupId,
          action: 'GROUP_INVITATION_REJECTED',
          resourceType: 'GroupInvitation',
          resourceId: invitation.id,
        },
        tx,
      );

      return { id: updated.id, status: updated.status };
    });
  }

  async requestJoinByCode(userId: string, dto: JoinByCodeDto) {
    await this.assertUserEmailVerified(userId, 'joining a group');
    const code = dto.inviteCode.trim().toUpperCase();
    const invitation = await this.prisma.groupInvitation.findUnique({
      where: { inviteCode: code },
      include: { group: true },
    });

    if (
      !invitation ||
      invitation.status !== InvitationStatus.PENDING ||
      invitation.expiresAt <= new Date()
    ) {
      throw new BadRequestException('Invalid or expired invitation code.');
    }

    const existingMembership = await this.prisma.groupMembership.findUnique({
      where: { groupId_userId: { groupId: invitation.groupId, userId } },
    });

    if (existingMembership && existingMembership.status === GroupMembershipStatus.ACTIVE) {
      throw new ConflictException('You are already an active member of this group.');
    }

    const existingPendingRequest = await this.prisma.membershipRequest.findFirst({
      where: {
        groupId: invitation.groupId,
        userId,
        status: MembershipRequestStatus.PENDING,
      },
    });

    if (existingPendingRequest) {
      throw new ConflictException('You already have a pending membership request for this group.');
    }

    return this.prisma.$transaction(async (tx) => {
      const request = await tx.membershipRequest.create({
        data: {
          groupId: invitation.groupId,
          userId,
          inviteCodeUsed: code,
          message: dto.message?.trim() || null,
          status: MembershipRequestStatus.PENDING,
        },
        include: {
          group: { select: { id: true, name: true } },
        },
      });

      await this.auditService.log(
        {
          actorUserId: userId,
          groupId: invitation.groupId,
          action: 'GROUP_MEMBERSHIP_REQUESTED',
          resourceType: 'MembershipRequest',
          resourceId: request.id,
        },
        tx,
      );

      if (this.notificationsService) {
        await this.notificationsService.notifyGroupMembers(
          invitation.groupId,
          {
            excludeUserId: userId,
            requiredPermission: 'MANAGE_MEMBERS',
            type: 'MEMBERSHIP_REQUEST_CREATED',
            title: `New Join Request: ${request.group.name}`,
            message: `A user requested to join ${request.group.name} using an invite code.`,
            metadata: { requestId: request.id },
          },
          tx,
        );
      }

      return request;
    });
  }

  async listMembershipRequests(groupId: string) {
    return this.prisma.membershipRequest.findMany({
      where: { groupId, status: MembershipRequestStatus.PENDING },
      include: {
        user: { select: { id: true, fullName: true, email: true, phone: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async approveMembershipRequest(
    groupId: string,
    requestId: string,
    actorUserId: string,
    actorContext: ActiveGroupContext,
    dto: ReviewMembershipRequestDto,
  ) {
    await this.rbacService.ensureSystemRolesAndPermissions();
    const roleCode = dto.roleCode ?? 'MEMBER';
    const role = await this.prisma.role.findUnique({ where: { code: roleCode } });
    if (!role || role.scope !== RoleScope.GROUP) {
      throw new BadRequestException('Invalid group role.');
    }
    if (role.code === 'OWNER' && actorContext.roleCode !== 'OWNER') {
      throw new ForbiddenException('Only a group owner can approve a member as OWNER.');
    }

    const reqRecord = await this.prisma.membershipRequest.findFirst({
      where: { id: requestId, groupId },
    });

    if (!reqRecord || reqRecord.status !== MembershipRequestStatus.PENDING) {
      throw new NotFoundException('Pending membership request not found.');
    }

    await this.assertUserEmailVerified(reqRecord.userId, 'joining a group');

    return this.prisma.$transaction(async (tx) => {
      await tx.membershipRequest.update({
        where: { id: reqRecord.id },
        data: {
          status: MembershipRequestStatus.APPROVED,
          reviewedById: actorUserId,
          reviewedAt: new Date(),
          reviewNote: dto.reviewNote?.trim() || null,
        },
      });

      const membership = await tx.groupMembership.upsert({
        where: { groupId_userId: { groupId, userId: reqRecord.userId } },
        update: {
          roleId: role.id,
          status: GroupMembershipStatus.ACTIVE,
          joinedAt: new Date(),
          leftAt: null,
        },
        create: {
          groupId,
          userId: reqRecord.userId,
          roleId: role.id,
          status: GroupMembershipStatus.ACTIVE,
          joinedAt: new Date(),
        },
      });

      await this.auditService.log(
        {
          actorUserId,
          groupId,
          action: 'GROUP_MEMBERSHIP_REQUEST_APPROVED',
          resourceType: 'MembershipRequest',
          resourceId: reqRecord.id,
          newValues: { targetUserId: reqRecord.userId, roleCode: role.code },
        },
        tx,
      );

      if (this.notificationsService && reqRecord.userId !== actorUserId) {
        await this.notificationsService.create(
          {
            userId: reqRecord.userId,
            groupId,
            type: 'MEMBERSHIP_DECISION',
            title: 'Membership Request Approved',
            message: `Your request to join the group was approved with role ${role.name}.`,
            metadata: { requestId: reqRecord.id, decision: 'APPROVED' },
          },
          tx,
        );
      }

      return membership;
    });
  }

  async rejectMembershipRequest(
    groupId: string,
    requestId: string,
    actorUserId: string,
    dto: ReviewMembershipRequestDto,
  ) {
    const reqRecord = await this.prisma.membershipRequest.findFirst({
      where: { id: requestId, groupId },
    });

    if (!reqRecord || reqRecord.status !== MembershipRequestStatus.PENDING) {
      throw new NotFoundException('Pending membership request not found.');
    }

    await this.assertUserEmailVerified(reqRecord.userId, 'joining a group');

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.membershipRequest.update({
        where: { id: reqRecord.id },
        data: {
          status: MembershipRequestStatus.REJECTED,
          reviewedById: actorUserId,
          reviewedAt: new Date(),
          reviewNote: dto.reviewNote?.trim() || null,
        },
      });

      await this.auditService.log(
        {
          actorUserId,
          groupId,
          action: 'GROUP_MEMBERSHIP_REQUEST_REJECTED',
          resourceType: 'MembershipRequest',
          resourceId: reqRecord.id,
          newValues: { targetUserId: reqRecord.userId },
        },
        tx,
      );

      if (this.notificationsService && reqRecord.userId !== actorUserId) {
        await this.notificationsService.create(
          {
            userId: reqRecord.userId,
            groupId,
            type: 'MEMBERSHIP_DECISION',
            title: 'Membership Request Declined',
            message: dto.reviewNote?.trim()
              ? `Your membership request was declined: ${dto.reviewNote.trim()}`
              : 'Your membership request was declined.',
            metadata: { requestId: reqRecord.id, decision: 'REJECTED' },
          },
          tx,
        );
      }

      return updated;
    });
  }

  private assertInvitationBelongsToUser(
    invitation: { email: string | null; phone: string | null },
    user: { email: string; phone: string | null },
  ): void {
    const emailMatches =
      invitation.email !== null && invitation.email.toLowerCase() === user.email.toLowerCase();
    const phoneMatches =
      invitation.phone !== null && user.phone !== null && invitation.phone === user.phone;

    if (!emailMatches && !phoneMatches) {
      throw new ForbiddenException('This invitation does not belong to your account.');
    }
  }

  private generateInviteCode(): string {
    const raw = crypto.randomBytes(4).toString('hex').toUpperCase();
    return `PP-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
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

  private async generateUniqueSlug(name: string): Promise<string> {
    const base = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80);
    const prefix = base || 'group';
    const suffix = crypto.randomBytes(3).toString('hex');
    const candidate = `${prefix}-${suffix}`;
    const existing = await this.prisma.group.findUnique({ where: { slug: candidate } });
    if (!existing) {
      return candidate;
    }
    return `${prefix}-${crypto.randomBytes(5).toString('hex')}`;
  }
}
