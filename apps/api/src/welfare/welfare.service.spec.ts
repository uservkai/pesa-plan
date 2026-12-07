import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import {
  AccountStatus,
  AccountType,
  ExpenseStatus,
  PaymentMethod,
  Prisma,
  TransactionCategory,
  WelfareRequestStatus,
} from '@prisma/client';
import Decimal from 'decimal.js';
import { AuditService } from '../audit/audit.service';
import { LedgerService } from '../ledger/ledger.service';
import { PrismaService } from '../prisma/prisma.service';
import { ActiveAccountContext } from '../rbac/rbac.service';
import { WelfareService } from './welfare.service';

describe('WelfareService', () => {
  const accountId = '11111111-1111-4111-8111-111111111111';
  const groupId = 'grp-1';

  let service: WelfareService;
  let prisma: {
    accountConfiguration: { findUnique: jest.Mock; upsert: jest.Mock };
    accountMembership: { findUnique: jest.Mock };
    financialTransaction: { findMany: jest.Mock };
    welfareRequest: { findMany: jest.Mock; findFirst: jest.Mock; create: jest.Mock; update: jest.Mock };
    expense: { create: jest.Mock; update: jest.Mock };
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
    accountType: AccountType.WELFARE_EMERGENCY,
    currency: 'KES',
    roleId: 'r-1',
    roleCode: 'TREASURER',
    roleName: 'Treasurer',
    permissions: [
      'VIEW_ACCOUNT',
      'RECORD_TRANSACTION',
      'APPROVE_EXPENSE',
      'MANAGE_TRANSACTIONS',
      'MANAGE_ACCOUNT_SETTINGS',
    ],
  };

  beforeEach(() => {
    prisma = {
      accountConfiguration: { findUnique: jest.fn(), upsert: jest.fn() },
      accountMembership: { findUnique: jest.fn() },
      financialTransaction: { findMany: jest.fn() },
      welfareRequest: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      expense: { create: jest.fn(), update: jest.fn() },
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma)),
    };
    ledgerService = {
      getAccountLedgerSummary: jest.fn().mockResolvedValue({ recordedBalance: '0.00' }),
      getAssetCodeForPaymentMethod: jest.fn().mockReturnValue('1100'),
      postAutomatedTransactionInTx: jest.fn().mockResolvedValue({ id: 'tx-wel-1', transactionNumber: 'TXN-WEL-1' }),
      acquireAccountLock: jest.fn().mockResolvedValue(undefined),
    };
    auditService = { log: jest.fn().mockResolvedValue(undefined) };

    service = new WelfareService(
      prisma as unknown as PrismaService,
      ledgerService as unknown as LedgerService,
      auditService as unknown as AuditService,
    );
  });

  it('records welfare contribution and posts balanced double-entry ledger lines', async () => {
    await service.recordContribution(accountId, 'user-1', activeCtx, {
      amount: '1500.00',
      paymentMethod: PaymentMethod.MPESA,
      paymentReference: 'MPESA-WEL-1',
    });

    expect(ledgerService.postAutomatedTransactionInTx).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        category: TransactionCategory.CONTRIBUTION,
        amount: new Decimal('1500.00'),
        lines: [
          expect.objectContaining({ ledgerCode: '1100', debitAmount: new Decimal('1500.00') }),
          expect.objectContaining({ ledgerCode: '4000', creditAmount: new Decimal('1500.00') }),
        ],
        referenceTag: expect.objectContaining({ provider: 'WELFARE_CONTRIBUTION', referenceCode: 'user-1' }),
      }),
    );
  });

  it('enforces eligibility rules (minimum contribution and max assistance)', async () => {
    prisma.accountConfiguration.findUnique.mockResolvedValue({
      allowSelfApproval: false,
      customRules: {
        minContributionTotal: '2000.00',
        maxAssistanceAmount: '10000.00',
        waitingPeriodDays: 0,
        allowSelfApproval: false,
      },
    });
    prisma.accountMembership.findUnique.mockResolvedValue({
      id: 'am-2',
      createdAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
    });
    prisma.financialTransaction.findMany.mockResolvedValue([
      { amount: new Prisma.Decimal('1000.0000') },
    ]);

    // Exceeds maxAssistanceAmount
    await expect(
      service.createRequest(accountId, 'member-2', activeCtx, {
        title: 'Medical',
        description: 'Hospital',
        requestedAmount: '15000.00',
      }),
    ).rejects.toThrow(BadRequestException);

    // Below minContributionTotal (1000 < 2000)
    await expect(
      service.createRequest(accountId, 'member-2', activeCtx, {
        title: 'Medical',
        description: 'Hospital',
        requestedAmount: '5000.00',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('approves welfare request without ledger movement and posts only on disbursement', async () => {
    prisma.welfareRequest.findFirst.mockResolvedValueOnce({
      id: 'wr-1',
      financialAccountId: accountId,
      beneficiaryUserId: 'member-2',
      submittedById: 'member-2',
      title: 'Medical support',
      description: 'Hospital bill',
      requestedAmount: new Prisma.Decimal('5000.0000'),
      status: WelfareRequestStatus.PENDING_APPROVAL,
      beneficiary: { fullName: 'John Doe' },
    });
    prisma.accountConfiguration.findUnique.mockResolvedValue({ allowSelfApproval: false });

    // Self-approval blocked
    await expect(
      service.reviewRequest(accountId, 'wr-1', 'member-2', activeCtx, { decision: 'APPROVED' }),
    ).rejects.toThrow(ForbiddenException);

    prisma.welfareRequest.findFirst.mockResolvedValueOnce({
      id: 'wr-1',
      financialAccountId: accountId,
      beneficiaryUserId: 'member-2',
      submittedById: 'member-2',
      title: 'Medical support',
      description: 'Hospital bill',
      requestedAmount: new Prisma.Decimal('5000.0000'),
      status: WelfareRequestStatus.PENDING_APPROVAL,
      beneficiary: { fullName: 'John Doe' },
    });
    prisma.expense.create.mockResolvedValue({ id: 'exp-w-1', status: ExpenseStatus.APPROVED });
    prisma.welfareRequest.update.mockResolvedValue({
      id: 'wr-1',
      status: WelfareRequestStatus.APPROVED,
      expenseId: 'exp-w-1',
    });

    const approved = await service.reviewRequest(accountId, 'wr-1', 'approver-1', activeCtx, {
      decision: 'APPROVED',
    });
    expect(approved.status).toBe(WelfareRequestStatus.APPROVED);
    expect(ledgerService.postAutomatedTransactionInTx).not.toHaveBeenCalled();

    // Now disburse
    prisma.welfareRequest.findFirst.mockResolvedValueOnce({
      id: 'wr-1',
      financialAccountId: accountId,
      title: 'Medical support',
      approvedAmount: new Prisma.Decimal('5000.0000'),
      status: WelfareRequestStatus.APPROVED,
      expenseId: 'exp-w-1',
      beneficiary: { fullName: 'John Doe' },
    });
    prisma.welfareRequest.update.mockResolvedValue({
      id: 'wr-1',
      status: WelfareRequestStatus.PAID,
    });

    const disbursed = await service.disburseRequest(accountId, 'wr-1', 'treasurer-1', activeCtx, {
      paymentMethod: PaymentMethod.MPESA,
      paymentReference: 'MPESA-WEL-PAY-1',
    });

    expect(disbursed.status).toBe(WelfareRequestStatus.PAID);
    expect(ledgerService.postAutomatedTransactionInTx).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        category: TransactionCategory.DISTRIBUTION,
        amount: new Decimal('5000.00'),
        lines: [
          expect.objectContaining({ ledgerCode: '5100', debitAmount: new Decimal('5000.00') }),
          expect.objectContaining({ ledgerCode: '1100', creditAmount: new Decimal('5000.00') }),
        ],
      }),
    );

    // Duplicate disbursement blocked
    prisma.welfareRequest.findFirst.mockResolvedValueOnce({
      id: 'wr-1',
      status: WelfareRequestStatus.PAID,
    });
    await expect(
      service.disburseRequest(accountId, 'wr-1', 'treasurer-1', activeCtx, {
        paymentMethod: PaymentMethod.MPESA,
        paymentReference: 'MPESA-WEL-PAY-2',
      }),
    ).rejects.toThrow(ConflictException);

    // Linked expense already paid via expense flow -> blocked
    prisma.welfareRequest.findFirst.mockResolvedValueOnce({
      id: 'wr-1',
      status: WelfareRequestStatus.APPROVED,
      approvedAmount: new Prisma.Decimal('5000.0000'),
      expense: { id: 'exp-w-1', status: ExpenseStatus.PAID, paymentTransactionId: 'tx-other' },
    });
    await expect(
      service.disburseRequest(accountId, 'wr-1', 'treasurer-1', activeCtx, {
        paymentMethod: PaymentMethod.MPESA,
        paymentReference: 'MPESA-WEL-PAY-3',
      }),
    ).rejects.toThrow(ConflictException);
  });
});
