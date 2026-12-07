import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import {
  AccountStatus,
  AccountType,
  ApprovableEntityType,
  ApprovalDecisionType,
  ApprovalRequestStatus,
  ExpenseStatus,
  PaymentMethod,
  Prisma,
  TransactionCategory,
} from '@prisma/client';
import Decimal from 'decimal.js';
import { AuditService } from '../audit/audit.service';
import { LedgerService } from '../ledger/ledger.service';
import { PrismaService } from '../prisma/prisma.service';
import { ActiveAccountContext } from '../rbac/rbac.service';
import { ExpensesService } from './expenses.service';

describe('ExpensesService', () => {
  const accountId = '11111111-1111-4111-8111-111111111111';
  const groupId = 'grp-1';

  let service: ExpensesService;
  let prisma: {
    approvalRule: { findUnique: jest.Mock; upsert: jest.Mock };
    accountConfiguration: { findUnique: jest.Mock; updateMany: jest.Mock };
    expense: { findMany: jest.Mock; findFirst: jest.Mock; create: jest.Mock; update: jest.Mock };
    approvalRequest: { findMany: jest.Mock; findFirst: jest.Mock; findUnique: jest.Mock; create: jest.Mock; update: jest.Mock };
    approvalDecision: { create: jest.Mock };
    $transaction: jest.Mock;
  };
  let ledgerService: {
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
    accountType: AccountType.FUNDRAISING,
    currency: 'KES',
    roleId: 'r-1',
    roleCode: 'TREASURER',
    roleName: 'Treasurer',
    permissions: ['VIEW_ACCOUNT', 'RECORD_EXPENSE', 'APPROVE_EXPENSE', 'MANAGE_TRANSACTIONS'],
  };

  beforeEach(() => {
    prisma = {
      approvalRule: { findUnique: jest.fn(), upsert: jest.fn() },
      accountConfiguration: { findUnique: jest.fn(), updateMany: jest.fn() },
      expense: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      approvalRequest: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      approvalDecision: { create: jest.fn() },
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma)),
    };
    ledgerService = {
      getAssetCodeForPaymentMethod: jest.fn().mockReturnValue('1100'),
      postAutomatedTransactionInTx: jest.fn().mockResolvedValue({ id: 'tx-exp-1', transactionNumber: 'TXN-EXP-1' }),
      acquireAccountLock: jest.fn().mockResolvedValue(undefined),
    };
    auditService = { log: jest.fn().mockResolvedValue(undefined) };

    service = new ExpensesService(
      prisma as unknown as PrismaService,
      ledgerService as unknown as LedgerService,
      auditService as unknown as AuditService,
    );
  });

  it('submits an expense request without posting to the ledger', async () => {
    prisma.approvalRule.findUnique.mockResolvedValue({ requiredApprovals: 2, allowSelfApproval: false });
    prisma.accountConfiguration.findUnique.mockResolvedValue(null);
    prisma.expense.create.mockResolvedValue({
      id: 'exp-1',
      title: 'Hospital Deposit',
      status: ExpenseStatus.PENDING_APPROVAL,
    });
    prisma.approvalRequest.create.mockResolvedValue({
      id: 'apr-1',
      requiredApprovals: 2,
      status: ApprovalRequestStatus.PENDING,
      decisions: [],
    });

    const result = await service.createExpense(accountId, 'user-1', activeCtx, {
      title: 'Hospital Deposit',
      description: 'Invoice INV-1',
      category: 'Medical',
      payee: 'KNH',
      amount: '5000.00',
    });

    expect(result.status).toBe(ExpenseStatus.PENDING_APPROVAL);
    expect(ledgerService.postAutomatedTransactionInTx).not.toHaveBeenCalled();
  });

  it('prevents self-approval when allowSelfApproval is false', async () => {
    prisma.expense.findFirst.mockResolvedValue({
      id: 'exp-1',
      financialAccountId: accountId,
      submittedById: 'user-1',
      status: ExpenseStatus.PENDING_APPROVAL,
    });
    prisma.approvalRule.findUnique.mockResolvedValue({ requiredApprovals: 1, allowSelfApproval: false });
    prisma.accountConfiguration.findUnique.mockResolvedValue(null);

    await expect(
      service.decideExpense(accountId, 'exp-1', 'user-1', activeCtx, {
        decision: ApprovalDecisionType.APPROVED,
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('requires configured number of approvals before marking APPROVED and still does not post to ledger', async () => {
    prisma.expense.findFirst.mockResolvedValue({
      id: 'exp-1',
      financialAccountId: accountId,
      submittedById: 'user-1',
      status: ExpenseStatus.PENDING_APPROVAL,
    });
    prisma.approvalRule.findUnique.mockResolvedValue({ requiredApprovals: 2, allowSelfApproval: false });
    prisma.accountConfiguration.findUnique.mockResolvedValue(null);
    prisma.approvalRequest.findFirst.mockResolvedValue({
      id: 'apr-1',
      entityType: ApprovableEntityType.EXPENSE,
      requiredApprovals: 2,
      decisions: [{ decidedById: 'approver-1', decision: ApprovalDecisionType.APPROVED }],
    });
    prisma.expense.update.mockResolvedValue({ id: 'exp-1', status: ExpenseStatus.APPROVED });
    prisma.approvalRequest.findUnique.mockResolvedValue({ id: 'apr-1', decisions: [] });

    const res = await service.decideExpense(accountId, 'exp-1', 'approver-2', activeCtx, {
      decision: ApprovalDecisionType.APPROVED,
    });

    expect(res.status).toBe(ExpenseStatus.APPROVED);
    expect(prisma.approvalRequest.update).toHaveBeenCalledWith({
      where: { id: 'apr-1' },
      data: { status: ApprovalRequestStatus.APPROVED },
    });
    expect(ledgerService.postAutomatedTransactionInTx).not.toHaveBeenCalled();
  });

  it('posts balanced double-entry ledger lines only on payExpense and blocks duplicate payments', async () => {
    prisma.expense.findFirst.mockResolvedValueOnce({
      id: 'exp-1',
      financialAccountId: accountId,
      title: 'Hospital Deposit',
      category: 'Medical',
      payee: 'KNH',
      amount: new Prisma.Decimal('5000.0000'),
      status: ExpenseStatus.APPROVED,
      paymentTransactionId: null,
    });
    prisma.expense.update.mockResolvedValue({
      id: 'exp-1',
      status: ExpenseStatus.PAID,
      paymentTransactionId: 'tx-exp-1',
    });

    const paid = await service.payExpense(accountId, 'exp-1', 'treasurer-1', activeCtx, {
      paymentMethod: PaymentMethod.MPESA,
      paymentReference: 'MPESA-PAY-001',
    });

    expect(paid.status).toBe(ExpenseStatus.PAID);
    expect(ledgerService.postAutomatedTransactionInTx).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        category: TransactionCategory.EXPENSE,
        amount: new Decimal('5000.00'),
        lines: [
          expect.objectContaining({ ledgerCode: '5000', debitAmount: new Decimal('5000.00') }),
          expect.objectContaining({ ledgerCode: '1100', creditAmount: new Decimal('5000.00') }),
        ],
      }),
    );

    prisma.expense.findFirst.mockResolvedValueOnce({
      id: 'exp-1',
      status: ExpenseStatus.PAID,
      paymentTransactionId: 'tx-exp-1',
    });
    await expect(
      service.payExpense(accountId, 'exp-1', 'treasurer-1', activeCtx, {
        paymentMethod: PaymentMethod.MPESA,
        paymentReference: 'MPESA-PAY-002',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('blocks direct expense payment for welfare-linked expenses to prevent double-payout bypass', async () => {
    prisma.expense.findFirst.mockResolvedValueOnce({
      id: 'exp-welfare',
      status: ExpenseStatus.APPROVED,
      paymentTransactionId: null,
      welfareRequest: { id: 'wr-1' },
    });

    await expect(
      service.payExpense(accountId, 'exp-welfare', 'treasurer-1', activeCtx, {
        paymentMethod: PaymentMethod.MPESA,
        paymentReference: 'MPESA-BYPASS',
      }),
    ).rejects.toThrow(BadRequestException);
    expect(ledgerService.postAutomatedTransactionInTx).not.toHaveBeenCalled();
  });
});
