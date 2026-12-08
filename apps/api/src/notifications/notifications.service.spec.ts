import { ForbiddenException } from '@nestjs/common';
import { AccountMembershipStatus, GroupMembershipStatus } from '@prisma/client';
import { NotificationsService } from './notifications.service';

describe('NotificationsService', () => {
  let service: NotificationsService;
  let prisma: any;

  beforeEach(() => {
    prisma = {
      notification: {
        create: jest.fn(),
        createMany: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(2),
        findUnique: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
      groupMembership: {
        findUnique: jest.fn(),
      },
      accountMembership: {
        findUnique: jest.fn(),
      },
    };
    service = new NotificationsService(prisma);
  });

  it('lists notifications with unreadCount and marks a notification as read', async () => {
    const list = await service.listForUser('user-1', { unreadOnly: true });
    expect(list.unreadCount).toBe(2);
    expect(prisma.notification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'user-1', isRead: false },
      }),
    );

    prisma.notification.findUnique.mockResolvedValueOnce({
      id: 'notif-1',
      userId: 'user-1',
      isRead: false,
    });
    prisma.notification.update.mockResolvedValueOnce({
      id: 'notif-1',
      userId: 'user-1',
      isRead: true,
    });

    const updated = await service.markAsRead('notif-1', 'user-1');
    expect(updated.isRead).toBe(true);
  });

  it('forbids accessing or marking another user notification', async () => {
    prisma.notification.findUnique.mockResolvedValueOnce({
      id: 'notif-2',
      userId: 'other-user',
      isRead: false,
    });

    await expect(service.markAsRead('notif-2', 'user-1')).rejects.toThrow(ForbiddenException);
  });

  it('verifies group and account membership for navigation flags', async () => {
    prisma.notification.findUnique.mockResolvedValueOnce({
      id: 'notif-3',
      userId: 'user-1',
      groupId: 'grp-1',
      financialAccountId: 'acct-1',
    });
    prisma.groupMembership.findUnique.mockResolvedValueOnce({
      status: GroupMembershipStatus.ACTIVE,
    });
    prisma.accountMembership.findUnique.mockResolvedValueOnce({
      status: AccountMembershipStatus.REMOVED,
    });

    const detail = await service.getByIdForUser('notif-3', 'user-1');
    expect(detail.canNavigateToGroup).toBe(true);
    expect(detail.canNavigateToAccount).toBe(false);
  });
});
