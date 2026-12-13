import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  AccountMembershipStatus,
  GroupMembershipStatus,
  GroupStatus,
  InvitationStatus,
  UserStatus,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CancelAccountDeletionDto,
  RequestAccountDeletionDto,
} from './dto/account-deletion.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';

export const ACCOUNT_DELETION_GRACE_DAYS = 90;
export const ACCOUNT_DELETION_CONFIRMATION = 'DELETE MY ACCOUNT';

interface RequestMeta {
  ipAddress?: string;
  userAgent?: string;
}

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
        timezone: true,
        lastLoginAt: true,
        createdAt: true,
        updatedAt: true,
        deletionRequestedAt: true,
        deletionScheduledFor: true,
        deletionCancelledAt: true,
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

  async requestAccountDeletion(
    userId: string,
    dto: RequestAccountDeletionDto,
    meta: RequestMeta = {},
  ) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt !== null || user.status === UserStatus.DELETED) {
      throw new NotFoundException('User not found.');
    }

    if (user.status === UserStatus.PENDING_DELETION || user.deletionRequestedAt !== null) {
      throw new ConflictException('An account deletion request is already pending.');
    }

    if (user.status !== UserStatus.ACTIVE) {
      throw new BadRequestException('Only active accounts can request deletion.');
    }

    const passwordMatches = await bcrypt.compare(dto.currentPassword, user.passwordHash);
    if (!passwordMatches) {
      throw new UnauthorizedException('Current password is incorrect.');
    }

    if (dto.confirmationText.trim().toUpperCase() !== ACCOUNT_DELETION_CONFIRMATION) {
      throw new BadRequestException(
        `Please type "${ACCOUNT_DELETION_CONFIRMATION}" to confirm account deletion.`,
      );
    }

    const activeMemberships = await this.prisma.groupMembership.findMany({
      where: {
        userId,
        status: GroupMembershipStatus.ACTIVE,
        group: {
          status: { not: GroupStatus.ARCHIVED },
        },
      },
      include: {
        role: { select: { code: true } },
        group: { select: { id: true, name: true, slug: true } },
      },
    });

    const blockingGroups: Array<{ id: string; name: string; slug: string }> = [];
    for (const membership of activeMemberships) {
      if (membership.role.code === 'OWNER') {
        const activeOwnerCount = await this.prisma.groupMembership.count({
          where: {
            groupId: membership.groupId,
            status: GroupMembershipStatus.ACTIVE,
            role: { code: 'OWNER' },
          },
        });
        if (activeOwnerCount <= 1) {
          blockingGroups.push(membership.group);
        }
      }
    }

    if (blockingGroups.length > 0) {
      const groupNames = blockingGroups.map((g) => g.name).join(', ');
      throw new ConflictException({
        message: `Cannot request account deletion while you are the sole owner of: ${groupNames}. Please transfer group ownership or resolve group administration first.`,
        blockingGroups,
      });
    }

    const now = new Date();
    const scheduledFor = new Date(
      now.getTime() + ACCOUNT_DELETION_GRACE_DAYS * 24 * 60 * 60 * 1000,
    );

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.updateMany({
        where: {
          id: userId,
          status: UserStatus.ACTIVE,
          deletedAt: null,
          deletionRequestedAt: null,
        },
        data: {
          status: UserStatus.PENDING_DELETION,
          deletionRequestedAt: now,
          deletionScheduledFor: scheduledFor,
          deletionCancelledAt: null,
        },
      });

      if (updated.count === 0) {
        throw new ConflictException('An account deletion request is already pending.');
      }

      const revokedSessions = await tx.userSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      });

      await this.auditService.log(
        {
          actorUserId: userId,
          action: 'USER_DELETION_REQUESTED',
          resourceType: 'User',
          resourceId: userId,
          previousValues: { status: user.status },
          newValues: {
            status: UserStatus.PENDING_DELETION,
            deletionRequestedAt: now.toISOString(),
            deletionScheduledFor: scheduledFor.toISOString(),
          },
          metadata: {
            gracePeriodDays: ACCOUNT_DELETION_GRACE_DAYS,
            sessionsRevoked: revokedSessions.count,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
    }, { maxWait: 10000, timeout: 20000 });

    return {
      status: UserStatus.PENDING_DELETION,
      deletionRequestedAt: now,
      deletionScheduledFor: scheduledFor,
      cancellationDeadline: scheduledFor,
      gracePeriodDays: ACCOUNT_DELETION_GRACE_DAYS,
      message:
        'Your account is scheduled for deletion after a 90-day grace period. All active sessions have been revoked.',
    };
  }

  async cancelAccountDeletion(dto: CancelAccountDeletionDto, meta: RequestMeta = {}) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (!user) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    const passwordMatches = await bcrypt.compare(dto.password, user.passwordHash);
    if (!passwordMatches) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    if (user.deletedAt !== null || user.status === UserStatus.DELETED) {
      throw new ConflictException(
        'This account has already been finalised for deletion and can no longer be restored.',
      );
    }

    if (user.status !== UserStatus.PENDING_DELETION || !user.deletionScheduledFor) {
      throw new BadRequestException('There is no pending deletion request for this account.');
    }

    const now = new Date();
    if (user.deletionScheduledFor <= now) {
      throw new ConflictException('The 90-day grace period for this deletion request has expired.');
    }

    await this.prisma.$transaction(async (tx) => {
      const restored = await tx.user.updateMany({
        where: {
          id: user.id,
          status: UserStatus.PENDING_DELETION,
          deletedAt: null,
          deletionScheduledFor: { gt: now },
        },
        data: {
          status: UserStatus.ACTIVE,
          deletionRequestedAt: null,
          deletionScheduledFor: null,
          deletionCancelledAt: now,
        },
      });

      if (restored.count === 0) {
        throw new ConflictException(
          'The 90-day grace period has expired or deletion has already been processed.',
        );
      }

      await this.auditService.log(
        {
          actorUserId: user.id,
          action: 'USER_DELETION_CANCELLED',
          resourceType: 'User',
          resourceId: user.id,
          previousValues: {
            status: UserStatus.PENDING_DELETION,
            deletionRequestedAt: user.deletionRequestedAt?.toISOString() ?? null,
            deletionScheduledFor: user.deletionScheduledFor?.toISOString() ?? null,
          },
          newValues: {
            status: UserStatus.ACTIVE,
            deletionCancelledAt: now.toISOString(),
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
        tx,
      );
    }, { maxWait: 10000, timeout: 20000 });

    return {
      cancelled: true,
      status: UserStatus.ACTIVE,
      deletionCancelledAt: now,
      message: 'Account deletion request cancelled. Please sign in again to continue.',
    };
  }

  async processExpiredDeletions(now: Date = new Date()): Promise<{ processed: number; skipped: number }> {
    const candidates = await this.prisma.user.findMany({
      where: {
        status: UserStatus.PENDING_DELETION,
        deletedAt: null,
        deletionScheduledFor: { lte: now },
      },
      select: {
        id: true,
        deletionRequestedAt: true,
        deletionScheduledFor: true,
      },
    });

    let processed = 0;
    let skipped = 0;

    for (const candidate of candidates) {
      const anonymizedPasswordHash = await bcrypt.hash(
        crypto.randomBytes(32).toString('hex'),
        10,
      );

      const didProcess = await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.user.updateMany({
          where: {
            id: candidate.id,
            status: UserStatus.PENDING_DELETION,
            deletedAt: null,
            deletionScheduledFor: { lte: now },
          },
          data: {
            status: UserStatus.DELETED,
            deletedAt: now,
            email: `deleted-${candidate.id}@anonymized.local`,
            phone: null,
            fullName: 'Deleted User',
            passwordHash: anonymizedPasswordHash,
            mfaEnabled: false,
            mfaMethod: null,
          },
        });

        if (claimed.count === 0) {
          return false;
        }

        await tx.userSession.updateMany({
          where: { userId: candidate.id, revokedAt: null },
          data: { revokedAt: now },
        });

        await tx.passwordResetToken.deleteMany({
          where: { userId: candidate.id },
        });

        await tx.groupMembership.updateMany({
          where: { userId: candidate.id, status: GroupMembershipStatus.ACTIVE },
          data: { status: GroupMembershipStatus.LEFT, leftAt: now },
        });

        await tx.accountMembership.updateMany({
          where: { userId: candidate.id, status: AccountMembershipStatus.ACTIVE },
          data: { status: AccountMembershipStatus.REMOVED },
        });

        await this.auditService.log(
          {
            actorUserId: candidate.id,
            action: 'USER_DELETION_FINALISED',
            resourceType: 'User',
            resourceId: candidate.id,
            previousValues: {
              status: UserStatus.PENDING_DELETION,
              deletionRequestedAt: candidate.deletionRequestedAt?.toISOString() ?? null,
              deletionScheduledFor: candidate.deletionScheduledFor?.toISOString() ?? null,
            },
            newValues: {
              status: UserStatus.DELETED,
              deletedAt: now.toISOString(),
              anonymized: true,
            },
            metadata: {
              preservedFinancialAndAuditRecords: true,
            },
          },
          tx,
        );

        return true;
      });

      if (didProcess) {
        processed += 1;
      } else {
        skipped += 1;
      }
    }

    return { processed, skipped };
  }
}
