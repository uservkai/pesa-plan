import { ConflictException, ForbiddenException } from '@nestjs/common';
import {
  AccountStatus,
  AccountType,
  ContributionVisibility,
  PaymentMethod,
  PledgeStatus,
  Prisma,
  TransactionCategory,
  VerificationStatus,
} from '@prisma/client';
import Decimal from 'decimal.js';
import { AuditService } from '../audit/audit.service';
import { LedgerService } from '../ledger/ledger.service';
import { PrismaService } from '../prisma/prisma.service';
import { ActiveAccountContext } from '../rbac/rbac.service';
import { FundraisingService } from './fundraising.service';

describe('FundraisingService', () => {
  const accountId = '11111111-1111-4111-8111-111111111111';
  const groupId = 'grp-1';
  const actorUserId = 'user-1';

  let service: FundraisingService;
  let prisma: {
    financialAccount: { findUnique: jest.Mock; update: jest.Mock };
    fundraisingCampaign: { upsert: jest.Mock };
    pledge: { findMany: jest.Mock; findFirst: jest.Mock; findUnique: jest.Mock; create: jest.Mock; update: jest.Mock };
    contribution: { findMany: jest.Mock; findFirst: jest.Mock; findUnique: jest.Mock; create: jest.Mock; update: jest.Mock };
    user: { findUnique: jest.Mock };
    $transaction: jest.Mock;
  };
  let ledgerService: {
    getAccountLedgerSummary: jest.Mock;
    getAssetCodeForPaymentMethod: jest.Mock;
    postAutomatedTransactionInTx: jest.Mock;
    acquireAccountLock: jest.Mock;
    reverseTransactionInTx: jest.Mock;
    reverseTransaction: jest.Mock;
  };
  let auditService: { log: jest.Mock };

  const activeCtx: ActiveAccountContext = {
    membershipId: 'am-1',
    accountId,
    groupId,
    accountStatus: AccountStatus.ACTIVE,
    accountType: AccountType.FUNDRAISING,
    currency: 'KES',
    roleId: 'r-1',
    roleCode: 'TREASURER',
    roleName: 'Treasurer',
    permissions: ['VIEW_ACCOUNT', 'RECORD_TRANSACTION', 'MANAGE_TRANSACTIONS', 'VIEW_MEMBER_CONTRIBUTIONS'],
  };

  beforeEach(() => {
    prisma = {
      financialAccount: { findUnique: jest.fn(), update: jest.fn() },
      fundraisingCampaign: { upsert: jest.fn() },
      pledge: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      contribution: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      user: { findUnique: jest.fn().mockResolvedValue({ fullName: 'Amina Wanjiku' }) },
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma)),
    };
    ledgerService = {
      getAccountLedgerSummary: jest.fn().mockResolvedValue({ recordedBalance: '0.00' }),
      getAssetCodeForPaymentMethod: jest.fn().mockReturnValue('1100'),
      postAutomatedTransactionInTx: jest.fn().mockResolvedValue({ id: 'tx-1', transactionNumber: 'TXN-1' }),
      acquireAccountLock: jest.fn().mockResolvedValue(undefined),
      reverseTransactionInTx: jest.fn().mockResolvedValue({ id: 'tx-rev-1' }),
      reverseTransaction: jest.fn().mockResolvedValue({ id: 'tx-rev-1' }),
    };
    auditService = { log: jest.fn().mockResolvedValue(undefined) };

    service = new FundraisingService(
      prisma as unknown as PrismaService,
      ledgerService as unknown as LedgerService,
      auditService as unknown as AuditService,
    );
  });

  it('records a pledge without posting any ledger transaction', async () => {
    prisma.pledge.create.mockResolvedValue({
      id: 'pl-1',
      pledgerName: 'Amina Wanjiku',
      amount: new Prisma.Decimal('10000.0000'),
      fulfilledAmount: new Prisma.Decimal('0.0000'),
      status: PledgeStatus.PENDING,
    });

    const pledge = await service.createPledge(accountId, actorUserId, activeCtx, {
      amount: '10000.00',
      description: 'Harambee pledge',
    });

    expect(pledge.status).toBe(PledgeStatus.PENDING);
    expect(ledgerService.postAutomatedTransactionInTx).not.toHaveBeenCalled();
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'PLEDGE_CREATED', resourceType: 'Pledge' }),
      prisma,
    );
  });

  it('records partial contribution against a pledge and posts balanced ledger lines', async () => {
    prisma.pledge.findFirst.mockResolvedValue({
      id: 'pl-1',
      financialAccountId: accountId,
      amount: new Prisma.Decimal('10000.0000'),
      fulfilledAmount: new Prisma.Decimal('0.0000'),
      status: PledgeStatus.PENDING,
    });
    prisma.contribution.create.mockResolvedValue({
      id: 'ct-1',
      amount: new Prisma.Decimal('4000.0000'),
      verificationStatus: VerificationStatus.RECORDED,
    });

    await service.recordContribution(accountId, actorUserId, activeCtx, {
      pledgeId: 'pl-1',
      amount: '4000.00',
      paymentMethod: PaymentMethod.MPESA,
      paymentReference: 'MPESA-001',
      transactionDate: '2026-12-05T10:00:00.000Z',
    });

    expect(ledgerService.postAutomatedTransactionInTx).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        category: TransactionCategory.PLEDGE_FULFILMENT,
        amount: new Decimal('4000.00'),
        lines: [
          expect.objectContaining({ ledgerCode: '1100', debitAmount: new Decimal('4000.00') }),
          expect.objectContaining({ ledgerCode: '4000', creditAmount: new Decimal('4000.00') }),
        ],
      }),
    );

    expect(prisma.pledge.update).toHaveBeenCalledWith({
      where: { id: 'pl-1' },
      data: {
        fulfilledAmount: new Prisma.Decimal('4000.0000'),
        status: PledgeStatus.PARTIALLY_FULFILLED,
      },
    });
  });

  it('enforces PRIVATE contribution visibility for ordinary members', async () => {
    prisma.financialAccount.findUnique.mockResolvedValue({
      contributionVisibility: ContributionVisibility.PRIVATE,
    });
    prisma.contribution.findMany.mockResolvedValue([]);

    const memberCtx: ActiveAccountContext = {
      ...activeCtx,
      roleCode: 'MEMBER',
      permissions: ['VIEW_ACCOUNT'],
    };

    await service.listContributions(accountId, 'member-2', memberCtx);

    expect(prisma.contribution.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { financialAccountId: accountId, contributorUserId: 'member-2' },
      }),
    );
  });

  it('reverses a contribution, updates pledge fulfilment, and prevents double reversal', async () => {
    prisma.contribution.findFirst.mockResolvedValueOnce({
      id: 'ct-1',
      financialAccountId: accountId,
      pledgeId: 'pl-1',
      transactionId: 'tx-1',
      amount: new Prisma.Decimal('4000.0000'),
      verificationStatus: VerificationStatus.RECORDED,
    });
    prisma.contribution.update.mockResolvedValue({
      id: 'ct-1',
      verificationStatus: VerificationStatus.REVERSED,
    });
    prisma.pledge.findUnique.mockResolvedValue({
      id: 'pl-1',
      amount: new Prisma.Decimal('10000.0000'),
      fulfilledAmount: new Prisma.Decimal('4000.0000'),
      status: PledgeStatus.PARTIALLY_FULFILLED,
    });

    prisma.contribution.findUnique.mockResolvedValueOnce({
      id: 'ct-1',
      verificationStatus: VerificationStatus.REVERSED,
    });

    const reversed = await service.reverseContribution(accountId, 'ct-1', actorUserId, activeCtx, {
      reason: 'Duplicate entry',
    });

    expect(reversed.verificationStatus).toBe(VerificationStatus.REVERSED);
    expect(ledgerService.reverseTransactionInTx).toHaveBeenCalledWith(
      prisma,
      accountId,
      'tx-1',
      actorUserId,
      groupId,
      'Duplicate entry',
    );

    prisma.contribution.findFirst.mockResolvedValueOnce({
      id: 'ct-1',
      financialAccountId: accountId,
      verificationStatus: VerificationStatus.REVERSED,
    });
    await expect(
      service.reverseContribution(accountId, 'ct-1', actorUserId, activeCtx, {
        reason: 'Again',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('forbids creating a pledge on behalf of another member without permission', async () => {
    const memberCtx: ActiveAccountContext = {
      ...activeCtx,
      permissions: ['VIEW_ACCOUNT'],
    };

    await expect(
      service.createPledge(accountId, 'member-1', memberCtx, {
        memberUserId: 'member-2',
        amount: '1000.00',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('allocates only the remaining pledge amount when a contribution exceeds it', async () => {
    prisma.pledge.findFirst.mockResolvedValue({
      id: 'pl-2',
      financialAccountId: accountId,
      amount: new Prisma.Decimal('3000.0000'),
      fulfilledAmount: new Prisma.Decimal('2000.0000'),
      status: PledgeStatus.PARTIALLY_FULFILLED,
    });
    prisma.contribution.create.mockImplementation(async ({ data }: any) => ({
      id: 'ct-over',
      ...data,
    }));

    const result = await service.recordContribution(accountId, actorUserId, activeCtx, {
      pledgeId: 'pl-2',
      amount: '1500.00',
      paymentMethod: PaymentMethod.MPESA,
      paymentReference: 'MPESA-OVER',
      transactionDate: '2026-12-06T10:00:00.000Z',
    });

    expect(result.allocatedToPledgeAmount.toString()).toBe('1000');
    expect(result.unallocatedAmount.toString()).toBe('500');
    expect(prisma.pledge.update).toHaveBeenCalledWith({
      where: { id: 'pl-2' },
      data: {
        fulfilledAmount: new Prisma.Decimal('3000.0000'),
        status: PledgeStatus.FULFILLED,
      },
    });
    expect(ledgerService.postAutomatedTransactionInTx).toHaveBeenCalledTimes(1);
    expect(ledgerService.postAutomatedTransactionInTx).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        amount: new Decimal('1500.00'),
      }),
    );
  });

  it('returns null completionPercentage when campaign has no target', async () => {
    prisma.financialAccount.findUnique.mockResolvedValue({
      id: accountId,
      name: 'Harambee',
      description: null,
      currency: 'KES',
      contributionVisibility: ContributionVisibility.TRANSPARENT,
      fundraisingCampaign: null,
    });
    prisma.pledge.findMany = jest.fn().mockResolvedValue([]);
    prisma.contribution.findMany = jest.fn().mockResolvedValue([
      { amount: new Prisma.Decimal('500.0000'), contributorUserId: actorUserId },
    ]);
    (prisma as unknown as Record<string, unknown>).expense = {
      findMany: jest.fn().mockResolvedValue([]),
    };
    ledgerService.getAccountLedgerSummary = jest.fn().mockResolvedValue({
      recordedBalance: '500.00',
    });

    const summary = await service.getFundraisingSummary(accountId, actorUserId, activeCtx);
    expect(summary.targetAmount).toBe('0.00');
    expect(summary.totalReceived).toBe('500.00');
    expect(summary.completionPercentage).toBeNull();
  });
});
