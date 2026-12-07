import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  AccountStatus,
  AccountType,
  InterestMethod,
  LoanApplicationStatus,
  LoanScheduleStatus,
  LoanStatus,
  PaymentMethod,
  Prisma,
  RepaymentAllocationMethod,
  SavingsRecordType,
  TransactionCategory,
} from '@prisma/client';
import Decimal from 'decimal.js';
import { AuditService } from '../audit/audit.service';
import { LedgerService } from '../ledger/ledger.service';
import { PrismaService } from '../prisma/prisma.service';
import { ActiveAccountContext } from '../rbac/rbac.service';
import { SavingsLendingService } from './savings-lending.service';

describe('SavingsLendingService', () => {
  const accountId = '11111111-1111-4111-8111-111111111111';
  const groupId = 'grp-1';

  let service: SavingsLendingService;
  let prisma: {
    accountConfiguration: { findUnique: jest.Mock; upsert: jest.Mock };
    savingsRecord: { findMany: jest.Mock; create: jest.Mock };
    loanConfiguration: { findUnique: jest.Mock; upsert: jest.Mock };
    loanApplication: { findMany: jest.Mock; findFirst: jest.Mock; create: jest.Mock; update: jest.Mock };
    loan: { findMany: jest.Mock; findFirst: jest.Mock; create: jest.Mock; update: jest.Mock };
    loanSchedule: { createMany: jest.Mock; update: jest.Mock };
    interestAssessment: { create: jest.Mock };
    loanRepayment: { create: jest.Mock };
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
    accountType: AccountType.SAVINGS_LENDING,
    currency: 'KES',
    roleId: 'r-1',
    roleCode: 'TREASURER',
    roleName: 'Treasurer',
    permissions: [
      'VIEW_ACCOUNT',
      'RECORD_TRANSACTION',
      'MANAGE_TRANSACTIONS',
      'MANAGE_LOANS',
      'MANAGE_ACCOUNT_SETTINGS',
    ],
  };

  beforeEach(() => {
    prisma = {
      accountConfiguration: { findUnique: jest.fn(), upsert: jest.fn() },
      savingsRecord: { findMany: jest.fn(), create: jest.fn() },
      loanConfiguration: { findUnique: jest.fn(), upsert: jest.fn() },
      loanApplication: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      loan: { findMany: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
      loanSchedule: { createMany: jest.fn(), update: jest.fn() },
      interestAssessment: { create: jest.fn() },
      loanRepayment: { create: jest.fn() },
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma)),
    };
    ledgerService = {
      getAssetCodeForPaymentMethod: jest.fn().mockReturnValue('1100'),
      postAutomatedTransactionInTx: jest.fn().mockResolvedValue({ id: 'tx-sl-1', transactionNumber: 'TXN-SL-1' }),
      acquireAccountLock: jest.fn().mockResolvedValue(undefined),
    };
    auditService = { log: jest.fn().mockResolvedValue(undefined) };

    service = new SavingsLendingService(
      prisma as unknown as PrismaService,
      ledgerService as unknown as LedgerService,
      auditService as unknown as AuditService,
    );
  });

  it('records savings deposit and enforces configurable withdrawal rules', async () => {
    prisma.savingsRecord.create.mockResolvedValue({
      id: 'sav-1',
      type: SavingsRecordType.DEPOSIT,
      amount: new Prisma.Decimal('5000.0000'),
    });

    await service.recordSavingsDeposit(accountId, 'user-1', activeCtx, {
      amount: '5000.00',
      paymentMethod: PaymentMethod.MPESA,
    });

    expect(ledgerService.postAutomatedTransactionInTx).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        category: TransactionCategory.SAVINGS_DEPOSIT,
        lines: [
          expect.objectContaining({ ledgerCode: '1100', debitAmount: new Decimal('5000.00') }),
          expect.objectContaining({ ledgerCode: '2000', creditAmount: new Decimal('5000.00') }),
        ],
      }),
    );

    prisma.accountConfiguration.findUnique.mockResolvedValue({
      customRules: { savings: { allowWithdrawals: true, minRemainingBalance: '1000.00' } },
    });
    prisma.savingsRecord.findMany.mockResolvedValue([
      { type: SavingsRecordType.DEPOSIT, amount: new Prisma.Decimal('5000.0000') },
    ]);

    await expect(
      service.recordSavingsWithdrawal(accountId, 'user-1', activeCtx, {
        amount: '4500.00',
        paymentMethod: PaymentMethod.MPESA,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('approves loan application without posting ledger and posts only on disbursement', async () => {
    prisma.loanApplication.findFirst.mockResolvedValue({
      id: 'la-1',
      financialAccountId: accountId,
      applicantUserId: 'borrower-1',
      requestedAmount: new Prisma.Decimal('10000.0000'),
      status: LoanApplicationStatus.PENDING,
    });
    prisma.accountConfiguration.findUnique.mockResolvedValue({ allowSelfApproval: false });
    prisma.loanConfiguration.findUnique.mockResolvedValue({
      monthlyInterestRate: new Prisma.Decimal('2.0000'),
      interestMethod: InterestMethod.DECLINING_PRINCIPAL_SIMPLE,
      repaymentAllocation: RepaymentAllocationMethod.INTEREST_FIRST,
      roundingDecimals: 2,
    });
    prisma.loanApplication.update.mockResolvedValue({ id: 'la-1', status: LoanApplicationStatus.APPROVED });
    prisma.loan.create.mockResolvedValue({ id: 'loan-1', status: LoanStatus.ACTIVE });

    await expect(
      service.reviewLoanApplication(accountId, 'la-1', 'borrower-1', activeCtx, {
        decision: 'APPROVED',
      }),
    ).rejects.toThrow(ForbiddenException);

    const reviewRes = await service.reviewLoanApplication(accountId, 'la-1', 'manager-1', activeCtx, {
      decision: 'APPROVED',
    });
    expect(reviewRes.loan?.id).toBe('loan-1');
    expect(ledgerService.postAutomatedTransactionInTx).not.toHaveBeenCalled();

    prisma.loan.findFirst.mockResolvedValue({
      id: 'loan-1',
      financialAccountId: accountId,
      principalAmount: new Prisma.Decimal('10000.0000'),
      interestRate: new Prisma.Decimal('2.0000'),
      interestMethod: InterestMethod.DECLINING_PRINCIPAL_SIMPLE,
      disbursedAt: null,
      disbursementTransactionId: null,
      application: { purpose: 'Inventory', repaymentMonths: 2 },
    });
    prisma.loan.update.mockResolvedValue({ id: 'loan-1', status: LoanStatus.ACTIVE });

    await service.disburseLoan(accountId, 'loan-1', 'treasurer-1', activeCtx, {
      paymentMethod: PaymentMethod.MPESA,
      paymentReference: 'MPESA-LOAN-1',
    });

    expect(ledgerService.postAutomatedTransactionInTx).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        category: TransactionCategory.LOAN_DISBURSEMENT,
        amount: new Decimal('10000.00'),
        lines: [
          expect.objectContaining({ ledgerCode: '1200', debitAmount: new Decimal('10000.00') }),
          expect.objectContaining({ ledgerCode: '1100', creditAmount: new Decimal('10000.00') }),
        ],
      }),
    );
    expect(prisma.loanSchedule.createMany).toHaveBeenCalledTimes(1);
  });

  it('assesses simple monthly interest on outstanding principal and allocates repayments interest-first', async () => {
    prisma.loan.findFirst.mockResolvedValueOnce({
      id: 'loan-1',
      financialAccountId: accountId,
      principalAmount: new Prisma.Decimal('10000.0000'),
      outstandingPrincipal: new Prisma.Decimal('8000.0000'),
      outstandingInterest: new Prisma.Decimal('100.0000'),
      interestRate: new Prisma.Decimal('5.0000'),
      interestMethod: InterestMethod.DECLINING_PRINCIPAL_SIMPLE,
      disbursedAt: new Date('2026-11-01T00:00:00.000Z'),
      status: LoanStatus.ACTIVE,
    });
    prisma.interestAssessment.create.mockResolvedValue({ id: 'ia-1' });

    await service.assessLoanInterest(accountId, 'loan-1', 'manager-1', activeCtx, {});

    // 5% of 8000 outstanding principal (not 8100, never compounding unpaid interest) = 400.00
    expect(ledgerService.postAutomatedTransactionInTx).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        category: TransactionCategory.INTEREST_INCOME,
        amount: new Decimal('400.00'),
      }),
    );
    expect(prisma.loan.update).toHaveBeenCalledWith({
      where: { id: 'loan-1' },
      data: { outstandingInterest: new Prisma.Decimal('500.0000') },
    });

    // Now repay 1500.00 with INTEREST_FIRST: 500 to interest, 1000 to principal
    prisma.loan.findFirst.mockResolvedValueOnce({
      id: 'loan-1',
      financialAccountId: accountId,
      outstandingPrincipal: new Prisma.Decimal('8000.0000'),
      outstandingInterest: new Prisma.Decimal('500.0000'),
      repaymentAllocation: RepaymentAllocationMethod.INTEREST_FIRST,
      disbursedAt: new Date('2026-11-01T00:00:00.000Z'),
      status: LoanStatus.ACTIVE,
      schedules: [
        {
          id: 'sc-1',
          expectedInterest: new Prisma.Decimal('500.0000'),
          paidInterest: new Prisma.Decimal('0.0000'),
          expectedPrincipal: new Prisma.Decimal('5000.0000'),
          paidPrincipal: new Prisma.Decimal('0.0000'),
          status: LoanScheduleStatus.PENDING,
        },
      ],
    });
    prisma.loanConfiguration.findUnique.mockResolvedValue({ allowPartialRepayment: true });
    prisma.loanRepayment.create.mockResolvedValue({
      id: 'rep-1',
      allocatedToInterest: new Prisma.Decimal('500.0000'),
      allocatedToPrincipal: new Prisma.Decimal('1000.0000'),
    });

    const repayment = await service.recordLoanRepayment(accountId, 'loan-1', 'treasurer-1', activeCtx, {
      amount: '1500.00',
      paymentMethod: PaymentMethod.MPESA,
    });

    expect(repayment.allocatedToInterest.toString()).toBe('500');
    expect(repayment.allocatedToPrincipal.toString()).toBe('1000');
    expect(prisma.loan.update).toHaveBeenLastCalledWith({
      where: { id: 'loan-1' },
      data: {
        outstandingInterest: new Prisma.Decimal('0.0000'),
        outstandingPrincipal: new Prisma.Decimal('7000.0000'),
        status: LoanStatus.ACTIVE,
      },
    });
  });
});
