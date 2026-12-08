import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AccountMembershipStatus, GroupMembershipStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface CreateNotificationInput {
  userId: string;
  groupId?: string | null;
  financialAccountId?: string | null;
  type: string;
  title: string;
  message: string;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: CreateNotificationInput, tx?: Prisma.TransactionClient) {
    const client = tx ?? this.prisma;
    if (!client.notification) return null;
    return client.notification.create({
      data: {
        userId: input.userId,
        groupId: input.groupId ?? null,
        financialAccountId: input.financialAccountId ?? null,
        type: input.type,
        title: input.title,
        message: input.message,
        metadata: input.metadata ? (input.metadata as Prisma.InputJsonValue) : undefined,
      },
    });
  }

  async createMany(inputs: CreateNotificationInput[], tx?: Prisma.TransactionClient) {
    if (inputs.length === 0) return { count: 0 };
    const client = tx ?? this.prisma;
    if (!client.notification) return { count: 0 };
    return client.notification.createMany({
      data: inputs.map((input) => ({
        userId: input.userId,
        groupId: input.groupId ?? null,
        financialAccountId: input.financialAccountId ?? null,
        type: input.type,
        title: input.title,
        message: input.message,
        metadata: input.metadata ? (input.metadata as Prisma.InputJsonValue) : undefined,
      })),
    });
  }

  async notifyAccountMembers(
    financialAccountId: string,
    params: {
      groupId: string;
      excludeUserId?: string;
      requiredPermission?: string;
      type: string;
      title: string;
      message: string;
      metadata?: Record<string, unknown>;
    },
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? this.prisma;
    if (!client.accountMembership) return;

    const memberships = await client.accountMembership.findMany({
      where: {
        financialAccountId,
        status: AccountMembershipStatus.ACTIVE,
      },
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
    });

    const targetUserIds: string[] = [];
    for (const m of memberships) {
      if (params.excludeUserId && m.userId === params.excludeUserId) {
        continue;
      }
      if (params.requiredPermission) {
        const perms = new Set(m.role.rolePermissions.map((rp) => rp.permission.code));
        for (const ov of m.permissionOverrides) {
          if (ov.granted) perms.add(ov.permission.code);
          else perms.delete(ov.permission.code);
        }
        if (!perms.has(params.requiredPermission)) {
          continue;
        }
      }
      targetUserIds.push(m.userId);
    }

    if (targetUserIds.length === 0) return;

    await this.createMany(
      targetUserIds.map((userId) => ({
        userId,
        groupId: params.groupId,
        financialAccountId,
        type: params.type,
        title: params.title,
        message: params.message,
        metadata: params.metadata,
      })),
      tx,
    );
  }

  async notifyGroupMembers(
    groupId: string,
    params: {
      excludeUserId?: string;
      requiredPermission?: string;
      type: string;
      title: string;
      message: string;
      metadata?: Record<string, unknown>;
    },
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? this.prisma;
    if (!client.groupMembership) return;

    const memberships = await client.groupMembership.findMany({
      where: {
        groupId,
        status: GroupMembershipStatus.ACTIVE,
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

    const targetUserIds: string[] = [];
    for (const m of memberships) {
      if (params.excludeUserId && m.userId === params.excludeUserId) {
        continue;
      }
      if (params.requiredPermission) {
        const perms = new Set(m.role.rolePermissions.map((rp) => rp.permission.code));
        if (!perms.has(params.requiredPermission)) {
          continue;
        }
      }
      targetUserIds.push(m.userId);
    }

    if (targetUserIds.length === 0) return;

    await this.createMany(
      targetUserIds.map((userId) => ({
        userId,
        groupId,
        type: params.type,
        title: params.title,
        message: params.message,
        metadata: params.metadata,
      })),
      tx,
    );
  }

  async listForUser(
    userId: string,
    options?: { unreadOnly?: boolean; limit?: number; offset?: number },
  ) {
    const take = Math.min(Math.max(options?.limit ?? 50, 1), 100);
    const skip = Math.max(options?.offset ?? 0, 0);
    const where: Prisma.NotificationWhereInput = {
      userId,
      ...(options?.unreadOnly ? { isRead: false } : {}),
    };

    const [items, total, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take,
        skip,
        include: {
          group: { select: { id: true, name: true } },
          financialAccount: { select: { id: true, name: true, accountType: true } },
        },
      }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { userId, isRead: false } }),
    ]);

    return { items, total, unreadCount, limit: take, offset: skip };
  }

  async getUnreadCount(userId: string) {
    const unreadCount = await this.prisma.notification.count({
      where: { userId, isRead: false },
    });
    return { unreadCount };
  }

  async getByIdForUser(notificationId: string, userId: string) {
    const notification = await this.prisma.notification.findUnique({
      where: { id: notificationId },
      include: {
        group: { select: { id: true, name: true } },
        financialAccount: { select: { id: true, name: true, accountType: true } },
      },
    });
    if (!notification) {
      throw new NotFoundException('Notification not found.');
    }
    if (notification.userId !== userId) {
      throw new ForbiddenException('You do not have access to this notification.');
    }

    let canNavigateToGroup = false;
    let canNavigateToAccount = false;

    if (notification.groupId) {
      const gm = await this.prisma.groupMembership.findUnique({
        where: { groupId_userId: { groupId: notification.groupId, userId } },
        select: { status: true },
      });
      canNavigateToGroup = gm?.status === GroupMembershipStatus.ACTIVE;
    }

    if (notification.financialAccountId) {
      const am = await this.prisma.accountMembership.findUnique({
        where: {
          financialAccountId_userId: {
            financialAccountId: notification.financialAccountId,
            userId,
          },
        },
        select: { status: true },
      });
      canNavigateToAccount = am?.status === AccountMembershipStatus.ACTIVE;
    }

    return {
      ...notification,
      canNavigateToGroup,
      canNavigateToAccount,
    };
  }

  async markAsRead(notificationId: string, userId: string) {
    const existing = await this.prisma.notification.findUnique({
      where: { id: notificationId },
    });
    if (!existing) {
      throw new NotFoundException('Notification not found.');
    }
    if (existing.userId !== userId) {
      throw new ForbiddenException('You do not have access to this notification.');
    }
    if (existing.isRead) {
      return existing;
    }
    return this.prisma.notification.update({
      where: { id: notificationId },
      data: { isRead: true, readAt: new Date() },
    });
  }

  async markAllAsRead(userId: string) {
    const result = await this.prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return { updatedCount: result.count };
  }
}
