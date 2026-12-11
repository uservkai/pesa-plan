import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { GroupMembershipStatus, InvitationStatus } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateProfileDto } from './dto/update-profile.dto';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        phone: true,
        fullName: true,
        status: true,
        emailVerifiedAt: true,
        timezone: true,
        lastLoginAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user) {
      throw new NotFoundException('User not found.');
    }

    return user;
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const existing = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!existing || existing.deletedAt !== null) {
      throw new NotFoundException('User not found.');
    }

    const nextPhone = dto.phone === undefined ? existing.phone : dto.phone?.trim() || null;
    if (nextPhone && nextPhone !== existing.phone) {
      const phoneOwner = await this.prisma.user.findUnique({ where: { phone: nextPhone } });
      if (phoneOwner && phoneOwner.id !== userId) {
        throw new ConflictException('This phone number is already associated with another account.');
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: userId },
        data: {
          fullName: dto.fullName !== undefined ? dto.fullName.trim() : existing.fullName,
          phone: nextPhone,
          timezone: dto.timezone !== undefined ? dto.timezone.trim() : existing.timezone,
        },
        select: {
          id: true,
          email: true,
          phone: true,
          fullName: true,
          status: true,
          emailVerifiedAt: true,
          timezone: true,
          lastLoginAt: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      await this.auditService.log(
        {
          actorUserId: userId,
          action: 'USER_PROFILE_UPDATED',
          resourceType: 'User',
          resourceId: userId,
          previousValues: {
            fullName: existing.fullName,
            phone: existing.phone,
            timezone: existing.timezone,
          },
          newValues: {
            fullName: user.fullName,
            phone: user.phone,
            timezone: user.timezone,
          },
        },
        tx,
      );

      return user;
    });

    return updated;
  }

  async getUserGroups(userId: string) {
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
                memberships: {
                  where: { status: GroupMembershipStatus.ACTIVE },
                },
              },
            },
          },
        },
        role: {
          include: {
            rolePermissions: {
              include: {
                permission: { select: { code: true } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    return memberships.map((m) => ({
      membershipId: m.id,
      joinedAt: m.joinedAt,
      role: {
        id: m.role.id,
        code: m.role.code,
        name: m.role.name,
      },
      permissions: m.role.rolePermissions.map((rp) => rp.permission.code),
      group: {
        id: m.group.id,
        name: m.group.name,
        slug: m.group.slug,
        description: m.group.description,
        category: m.group.category,
        country: m.group.country,
        currency: m.group.currency,
        status: m.group.status,
        memberCount: m.group._count.memberships,
        createdAt: m.group.createdAt,
      },
    }));
  }

  async getPendingInvitations(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, phone: true },
    });

    if (!user) {
      throw new NotFoundException('User not found.');
    }

    const matchFilters: Array<{ email?: string; phone?: string }> = [{ email: user.email }];
    if (user.phone) {
      matchFilters.push({ phone: user.phone });
    }

    const invitations = await this.prisma.groupInvitation.findMany({
      where: {
        status: InvitationStatus.PENDING,
        expiresAt: { gt: new Date() },
        OR: matchFilters,
      },
      include: {
        group: {
          select: { id: true, name: true, slug: true, category: true, currency: true },
        },
        role: {
          select: { id: true, code: true, name: true },
        },
        invitedBy: {
          select: { id: true, fullName: true, email: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return invitations.map((inv) => ({
      id: inv.id,
      inviteCode: inv.inviteCode,
      email: inv.email,
      phone: inv.phone,
      status: inv.status,
      expiresAt: inv.expiresAt,
      createdAt: inv.createdAt,
      group: inv.group,
      role: inv.role,
      invitedBy: inv.invitedBy,
    }));
  }
}
