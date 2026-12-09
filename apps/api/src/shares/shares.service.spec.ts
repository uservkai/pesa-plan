import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  AccountStatus,
  AccountType,
  DistributionMethod,
  DistributionStatus,
  PaymentMethod,
  Prisma,
  ShareTransactionType,
  TransactionCategory,
} from '@prisma/client';
import Decimal from 'decimal.js';
import { AuditService } from '../audit/audit.service';
import { LedgerService } from '../ledger/ledger.service';
import { PrismaService } from '../prisma/prisma.service';
import { ActiveAccountContext } from '../rbac/rbac.service';
import { SharesService } from './shares.service';

describe('SharesService', () => {
  const accountId = '11111111-1111-4111-8111-111111111111';
  const groupId = 'grp-1';

  let service: SharesService;
  let prisma: {
    shareConfiguration: { findUnique: jest.Mock; upsert: jest.Mock };
    memberShareholding: { findUnique: jest.Mock; findMany: jest.Mock; upsert: jest.Mock; update: jest.Mock };
    shareTransaction: { findMany: jest.Mock; create: jest.Mock };
    distribution: { findMany: jest.Mock; findFirst: jest.Mock; create: jest.Mock; update: jest.Mock };
    accountConfiguration: { findUnique: jest.Mock };
    $transaction: jest.Mock;
  };
  let ledgerService: {
    getAccountLedgerSummary: jest.Mock;
    getAssetCodeForPaymentMethod: jest.Mock;
    postAutomatedTransactionInTx: jest.Mock;
    acquireAccountLock: jest.Mock;
  };
  let auditService: { log: jest.Mock };

  const activeCtx: ActiveAccountContext = {
    membershipId: 'am-1',
    accountId,
    groupId,
    accountStatus: AccountStatus.ACTIVE,
    accountType: AccountType.SHARE_SAVINGS,
    currency: 'KES',
    roleId: 'r-1',
    roleCode: 'OWNER',
    roleName: 'Group Owner',
    permissions: ['VIEW_ACCOUNT', 'MANAGE_SHARES', 'APPROVE_EXPENSE', 'MANAGE_ACCOUNT_SETTINGS'],
  };

  beforeEach(() => {
    prisma = {
      shareConfiguration: { findUnique: jest.fn(), upsert: jest.fn() },
      memberShareholding: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        upsert: jest.fn(),
        update: jest.fn(),
      },
      shareTransaction: { findMany: jest.fn(), create: jest.fn() },
      distribution: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
      accountConfiguration: { findUnique: jest.fn() },
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma)),
    };
    ledgerService = {
      getAccountLedgerSummary: jest.fn().mockResolvedValue({ recordedBalance: '0.00' }),
      getAssetCodeForPaymentMethod: jest.fn().mockReturnValue('1100'),
      postAutomatedTransactionInTx: jest.fn().mockResolvedValue({ id: 'tx-sh-1', transactionNumber: 'TXN-SH-1' }),
      acquireAccountLock: jest.fn().mockResolvedValue(undefined),
    };
    auditService = { log: jest.fn().mockResolvedValue(undefined) };

    service = new SharesService(
      prisma as unknown as PrismaService,
      ledgerService as unknown as LedgerService,
      auditService as unknown as AuditService,
    );
  });

  it('purchases shares with Decimal math, updates shareholding, and posts ledger equity credit', async () => {
    prisma.shareConfiguration.findUnique.mockResolvedValue({
      shareValue: new Prisma.Decimal('1000.0000'),
      minShares: 2,
      maxShares: 20,
    });
    prisma.memberShareholding.findUnique.mockResolvedValue(null);
    prisma.shareTransaction.create.mockResolvedValue({
      id: 'st-1',
      type: ShareTransactionType.PURCHASE,
      shares: new Prisma.Decimal('5.0000'),
      totalAmount: new Prisma.Decimal('5000.0000'),
    });

    const res = await service.purchaseShares(accountId, 'user-1', activeCtx, {
      shares: '5',
      paymentMethod: PaymentMethod.MPESA,
      paymentReference: 'MPESA-SH-1',
    });

    expect(res.type).toBe(ShareTransactionType.PURCHASE);
    expect(ledgerService.postAutomatedTransactionInTx).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        category: TransactionCategory.SHARE_PURCHASE,
        amount: new Decimal('5000.00'),
        lines: [
          expect.objectContaining({ ledgerCode: '1100', debitAmount: new Decimal('5000.00') }),
          expect.objectContaining({ ledgerCode: '3000', creditAmount: new Decimal('5000.00') }),
        ],
      }),
    );
  });

  it('blocks share redemption when disabled and posts equity debit when enabled', async () => {
    prisma.shareConfiguration.findUnique.mockResolvedValueOnce({
      shareValue: new Prisma.Decimal('1000.0000'),
      allowRedemption: false,
    });

    await expect(
      service.redeemShares(accountId, 'user-1', activeCtx, {
        shares: '2',
        paymentMethod: PaymentMethod.BANK_TRANSFER,
        reason: 'Exit',
      }),
    ).rejects.toThrow(BadRequestException);

    prisma.shareConfiguration.findUnique.mockResolvedValueOnce({
      shareValue: new Prisma.Decimal('1000.0000'),
      allowRedemption: true,
      allowPartialRedemption: true,
      minShares: 1,
    });
    prisma.memberShareholding.findUnique.mockResolvedValue({
      id: 'msh-1',
      totalShares: new Prisma.Decimal('5.0000'),
    });
    prisma.shareTransaction.create.mockResolvedValue({
      id: 'st-2',
      type: ShareTransactionType.REDEMPTION,
    });

    await service.redeemShares(accountId, 'user-1', activeCtx, {
      shares: '2',
      paymentMethod: PaymentMethod.BANK_TRANSFER,
      reason: 'Partial exit',
    });

    expect(ledgerService.postAutomatedTransactionInTx).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        category: TransactionCategory.SHARE_REDEMPTION,
        amount: new Decimal('2000.00'),
        lines: [
          expect.objectContaining({ ledgerCode: '3000', debitAmount: new Decimal('2000.00') }),
          expect.objectContaining({ ledgerCode: '1100', creditAmount: new Decimal('2000.00') }),
        ],
      }),
    );
  });

  it('transfers shares between members when allowTransfer is enabled', async () => {
    prisma.shareConfiguration.findUnique.mockResolvedValue({
      shareValue: new Prisma.Decimal('1000.0000'),
      maxShares: 50,
      allowTransfer: true,
    });
    prisma.memberShareholding.findUnique
      .mockResolvedValueOnce({ id: 'msh-1', totalShares: new Prisma.Decimal('10.0000') })
      .mockResolvedValueOnce({ id: 'msh-2', totalShares: new Prisma.Decimal('5.0000') });
    prisma.shareTransaction.create
      .mockResolvedValueOnce({ id: 'st-out', type: ShareTransactionType.TRANSFER_OUT })
      .mockResolvedValueOnce({ id: 'st-in', type: ShareTransactionType.TRANSFER_IN });

    const res = await service.transferShares(accountId, 'user-1', activeCtx, {
      toUserId: 'user-2',
      shares: '3',
      reason: 'Gift transfer',
    });

    expect(res.transferOut?.type).toBe(ShareTransactionType.TRANSFER_OUT);
    expect(res.transferIn?.type).toBe(ShareTransactionType.TRANSFER_IN);
    expect(prisma.memberShareholding.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'msh-1' },
        data: expect.objectContaining({ totalShares: new Prisma.Decimal('7.0000') }),
      }),
    );
  });

  it('creates proportional surplus distribution and prevents self-approval', async () => {
    prisma.shareConfiguration.findUnique.mockResolvedValue({
      distributionMethod: DistributionMethod.PROPORTIONAL_SHARES,
    });
    prisma.memberShareholding.findMany.mockResolvedValue([
      { userId: 'u-1', totalShares: new Prisma.Decimal('3.0000') },
      { userId: 'u-2', totalShares: new Prisma.Decimal('1.0000') },
    ]);
    prisma.distribution.create.mockImplementation(async ({ data }) => ({
      id: 'dist-1',
      ...data,
    }));

    const created = await service.createDistribution(accountId, 'creator-1', activeCtx, {
      totalIncome: '10000.00',
      totalExpenses: '2000.00',
      distributedAmount: '4000.00',
    });

    expect(created.status).toBe(DistributionStatus.PENDING_APPROVAL);
    expect(prisma.distribution.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          allocations: {
            create: expect.arrayContaining([
              expect.objectContaining({
                userId: 'u-1',
                eligibleShares: new Prisma.Decimal('3.0000'),
                amount: new Prisma.Decimal('3000.0000'),
              }),
              expect.objectContaining({
                userId: 'u-2',
                eligibleShares: new Prisma.Decimal('1.0000'),
                amount: new Prisma.Decimal('1000.0000'),
              }),
            ]),
          },
        }),
      }),
    );

    prisma.distribution.findFirst.mockResolvedValue({
      id: 'dist-1',
      status: DistributionStatus.PENDING_APPROVAL,
      createdById: 'creator-1',
      distributedAmount: new Prisma.Decimal('4000.0000'),
      allocations: [{ userId: 'u-1' }, { userId: 'u-2' }],
    });
    prisma.accountConfiguration.findUnique.mockResolvedValue({ allowSelfApproval: false });

    await expect(
      service.approveDistribution(accountId, 'dist-1', 'creator-1', activeCtx, {
        paymentMethod: PaymentMethod.BANK_TRANSFER,
      }),
    ).rejects.toThrow(ForbiddenException);
  });
});
