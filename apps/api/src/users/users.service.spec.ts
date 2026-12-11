import {
  BadRequestException,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  AccountMembershipStatus,
  GroupMembershipStatus,
  UserStatus,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  ACCOUNT_DELETION_CONFIRMATION,
  ACCOUNT_DELETION_GRACE_DAYS,
  UsersService,
} from './users.service';

describe('UsersService — Account Deletion Lifecycle', () => {
  let service: UsersService;
  let passwordHash: string;
  let prisma: {
    user: {
      findUnique: jest.Mock;
      findMany: jest.Mock;
      updateMany: jest.Mock;
    };
    userSession: {
      updateMany: jest.Mock;
    };
    passwordResetToken: {
      deleteMany: jest.Mock;
    };
    groupMembership: {
      findMany: jest.Mock;
      count: jest.Mock;
      updateMany: jest.Mock;
    };
    accountMembership: {
      updateMany: jest.Mock;
    };
    $transaction: jest.Mock;
  };
  let auditService: { log: jest.Mock };

  beforeAll(async () => {
    passwordHash = await bcrypt.hash('CorrectPass123!', 4);
  });

  beforeEach(() => {
    prisma = {
      user: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        updateMany: jest.fn(),
      },
      userSession: {
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
      passwordResetToken: {
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      groupMembership: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      accountMembership: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma)),
    };

    auditService = {
      log: jest.fn().mockResolvedValue(undefined),
    };

    service = new UsersService(
      prisma as unknown as PrismaService,
      auditService as unknown as AuditService,
    );
  });

  it('requests deletion with valid password & confirmation, sets 90-day grace period, revokes sessions, and audits', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'amina@example.com',
      passwordHash,
      status: UserStatus.ACTIVE,
      deletedAt: null,
      deletionRequestedAt: null,
    });
    prisma.groupMembership.findMany.mockResolvedValue([
      {
        groupId: 'grp-1',
        role: { code: 'MEMBER' },
        group: { id: 'grp-1', name: 'Harambee Chama', slug: 'harambee-chama' },
      },
    ]);
    prisma.user.updateMany.mockResolvedValue({ count: 1 });

    const before = Date.now();
    const res = await service.requestAccountDeletion('user-1', {
      currentPassword: 'CorrectPass123!',
      confirmationText: ACCOUNT_DELETION_CONFIRMATION,
    });

    expect(res.status).toBe(UserStatus.PENDING_DELETION);
    expect(res.gracePeriodDays).toBe(ACCOUNT_DELETION_GRACE_DAYS);
    const expectedMin = before + 89 * 24 * 60 * 60 * 1000;
    expect(res.deletionScheduledFor.getTime()).toBeGreaterThan(expectedMin);
    expect(res.cancellationDeadline).toEqual(res.deletionScheduledFor);

    expect(prisma.userSession.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'user-1',
        action: 'USER_DELETION_REQUESTED',
        resourceType: 'User',
        resourceId: 'user-1',
      }),
      prisma,
    );
  });

  it('rejects deletion request when current password is incorrect', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      passwordHash,
      status: UserStatus.ACTIVE,
      deletedAt: null,
      deletionRequestedAt: null,
    });

    await expect(
      service.requestAccountDeletion('user-1', {
        currentPassword: 'WrongPassword!',
        confirmationText: ACCOUNT_DELETION_CONFIRMATION,
      }),
    ).rejects.toThrow(UnauthorizedException);

    expect(prisma.user.updateMany).not.toHaveBeenCalled();
    expect(prisma.userSession.updateMany).not.toHaveBeenCalled();
  });

  it('rejects deletion request when confirmation phrase is missing or wrong', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      passwordHash,
      status: UserStatus.ACTIVE,
      deletedAt: null,
      deletionRequestedAt: null,
    });

    await expect(
      service.requestAccountDeletion('user-1', {
        currentPassword: 'CorrectPass123!',
        confirmationText: 'confirm',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects duplicate deletion requests when already pending', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      passwordHash,
      status: UserStatus.PENDING_DELETION,
      deletedAt: null,
      deletionRequestedAt: new Date(),
    });

    await expect(
      service.requestAccountDeletion('user-1', {
        currentPassword: 'CorrectPass123!',
        confirmationText: ACCOUNT_DELETION_CONFIRMATION,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('blocks deletion when user is the sole active OWNER of a group', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      passwordHash,
      status: UserStatus.ACTIVE,
      deletedAt: null,
      deletionRequestedAt: null,
    });
    prisma.groupMembership.findMany.mockResolvedValue([
      {
        groupId: 'grp-sole',
        role: { code: 'OWNER' },
        group: { id: 'grp-sole', name: 'Umoja Savings', slug: 'umoja-savings' },
      },
    ]);
    prisma.groupMembership.count.mockResolvedValue(1);

    await expect(
      service.requestAccountDeletion('user-1', {
        currentPassword: 'CorrectPass123!',
        confirmationText: ACCOUNT_DELETION_CONFIRMATION,
      }),
    ).rejects.toThrow(/Umoja Savings/);

    expect(prisma.user.updateMany).not.toHaveBeenCalled();
  });

  it('allows deletion after ownership transfer (when another active OWNER exists or role is no longer OWNER)', async () => {
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      passwordHash,
      status: UserStatus.ACTIVE,
      deletedAt: null,
      deletionRequestedAt: null,
    });
    prisma.groupMembership.findMany.mockResolvedValue([
      {
        groupId: 'grp-transferred',
        role: { code: 'CHAIRPERSON' },
        group: { id: 'grp-transferred', name: 'Umoja Savings', slug: 'umoja-savings' },
      },
    ]);
    prisma.user.updateMany.mockResolvedValue({ count: 1 });

    const res = await service.requestAccountDeletion('user-1', {
      currentPassword: 'CorrectPass123!',
      confirmationText: ACCOUNT_DELETION_CONFIRMATION,
    });

    expect(res.status).toBe(UserStatus.PENDING_DELETION);
  });

  it('cancels pending deletion within the 90-day grace period without restoring revoked sessions', async () => {
    const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'amina@example.com',
      passwordHash,
      status: UserStatus.PENDING_DELETION,
      deletedAt: null,
      deletionRequestedAt: new Date(),
      deletionScheduledFor: future,
    });
    prisma.user.updateMany.mockResolvedValue({ count: 1 });

    const res = await service.cancelAccountDeletion({
      email: 'amina@example.com',
      password: 'CorrectPass123!',
    });

    expect(res.cancelled).toBe(true);
    expect(res.status).toBe(UserStatus.ACTIVE);
    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'user-1',
        status: UserStatus.PENDING_DELETION,
        deletedAt: null,
        deletionScheduledFor: { gt: expect.any(Date) },
      },
      data: {
        status: UserStatus.ACTIVE,
        deletionRequestedAt: null,
        deletionScheduledFor: null,
        deletionCancelledAt: expect.any(Date),
      },
    });
    expect(prisma.userSession.updateMany).not.toHaveBeenCalled();
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'user-1',
        action: 'USER_DELETION_CANCELLED',
      }),
      prisma,
    );
  });

  it('rejects cancellation after the 90-day grace period has expired', async () => {
    const past = new Date(Date.now() - 1000);
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'amina@example.com',
      passwordHash,
      status: UserStatus.PENDING_DELETION,
      deletedAt: null,
      deletionRequestedAt: new Date(Date.now() - 91 * 24 * 60 * 60 * 1000),
      deletionScheduledFor: past,
    });

    await expect(
      service.cancelAccountDeletion({
        email: 'amina@example.com',
        password: 'CorrectPass123!',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('processes expired deletions idempotently, anonymising PII while preserving ledger and audit records', async () => {
    const past = new Date(Date.now() - 60_000);
    prisma.user.findMany.mockResolvedValue([
      {
        id: 'user-expired',
        deletionRequestedAt: new Date(Date.now() - 91 * 24 * 60 * 60 * 1000),
        deletionScheduledFor: past,
      },
    ]);
    prisma.user.updateMany.mockResolvedValue({ count: 1 });

    const result = await service.processExpiredDeletions(new Date());

    expect(result).toEqual({ processed: 1, skipped: 0 });
    expect(prisma.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'user-expired',
          status: UserStatus.PENDING_DELETION,
          deletedAt: null,
        }),
        data: expect.objectContaining({
          status: UserStatus.DELETED,
          deletedAt: expect.any(Date),
          email: 'deleted-user-expired@anonymized.local',
          phone: null,
          fullName: 'Deleted User',
        }),
      }),
    );
    expect(prisma.groupMembership.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-expired', status: GroupMembershipStatus.ACTIVE },
      data: { status: GroupMembershipStatus.LEFT, leftAt: expect.any(Date) },
    });
    expect(prisma.accountMembership.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-expired', status: AccountMembershipStatus.ACTIVE },
      data: { status: AccountMembershipStatus.REMOVED },
    });
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'user-expired',
        action: 'USER_DELETION_FINALISED',
        metadata: { preservedFinancialAndAuditRecords: true },
      }),
      prisma,
    );
  });

  it('handles race conditions and retries safely when atomic claim returns 0', async () => {
    const past = new Date(Date.now() - 60_000);
    prisma.user.findMany.mockResolvedValue([
      {
        id: 'user-raced',
        deletionRequestedAt: new Date(Date.now() - 91 * 24 * 60 * 60 * 1000),
        deletionScheduledFor: past,
      },
    ]);
    // Simulates concurrent cancellation or prior retry having already updated the row
    prisma.user.updateMany.mockResolvedValue({ count: 0 });

    const result = await service.processExpiredDeletions(new Date());

    expect(result).toEqual({ processed: 0, skipped: 1 });
    expect(prisma.groupMembership.updateMany).not.toHaveBeenCalled();
    expect(auditService.log).not.toHaveBeenCalled();
  });

  it('rejects cancellation when scheduled processing wins the race condition', async () => {
    const future = new Date(Date.now() + 10_000);
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'amina@example.com',
      passwordHash,
      status: UserStatus.PENDING_DELETION,
      deletedAt: null,
      deletionRequestedAt: new Date(),
      deletionScheduledFor: future,
    });
    // Simulates scheduled job having just finalised the row before the transaction ran
    prisma.user.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      service.cancelAccountDeletion({
        email: 'amina@example.com',
        password: 'CorrectPass123!',
      }),
    ).rejects.toThrow(ConflictException);
  });
});
