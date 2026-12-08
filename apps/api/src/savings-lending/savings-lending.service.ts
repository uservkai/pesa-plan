import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  AccountStatus,
  AccountType,
  InterestMethod,
  LoanApplicationStatus,
  LoanScheduleStatus,
  LoanStatus,
  Prisma,
  RepaymentAllocationMethod,
  SavingsRecordType,
  TransactionCategory,
  TransactionStatus,
} from '@prisma/client';
import Decimal from 'decimal.js';
import { AuditService } from '../audit/audit.service';
import { IdempotencyService } from '../common/idempotency/idempotency.service';
import { formatMoneyString, toDecimal } from '../common/money/money.util';
import { LedgerService } from '../ledger/ledger.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { ActiveAccountContext } from '../rbac/rbac.service';
import {
  AssessInterestDto,
  CreateLoanApplicationDto,
  DisburseLoanDto,
  RecordLoanRepaymentDto,
  RecordSavingsDto,
  ReviewLoanApplicationDto,
  UpsertLoanConfigurationDto,
  UpsertSavingsConfigurationDto,
} from './dto/savings-lending.dto';

export interface SavingsWithdrawalRules {
  allowWithdrawals: boolean;
  minRemainingBalance: string;
}

const DEFAULT_SAVINGS_RULES: SavingsWithdrawalRules = {
  allowWithdrawals: true,
  minRemainingBalance: '0.00',
};

@Injectable()
export class SavingsLendingService {
  private fallbackIdempotency?: IdempotencyService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledgerService: LedgerService,
    private readonly auditService: AuditService,
    @Optional() private readonly idempotencyService?: IdempotencyService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  private get idempotency(): IdempotencyService {
    return this.idempotencyService ?? (this.fallbackIdempotency ??= new IdempotencyService());
  }

  // ==========================================================================
  // SAVINGS
  // ==========================================================================

  async getSavingsSummary(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
  ) {
    const canSeeAll =
      context.permissions.includes('VIEW_MEMBER_CONTRIBUTIONS') ||
      context.permissions.includes('MANAGE_TRANSACTIONS') ||
      context.permissions.includes('MANAGE_LOANS');

    const [acctConfig, records] = await Promise.all([
      this.prisma.accountConfiguration.findUnique({ where: { financialAccountId: accountId } }),
      this.prisma.savingsRecord.findMany({
        where: {
          financialAccountId: accountId,
          transaction: { status: TransactionStatus.POSTED },
        },
        include: {
          user: { select: { id: true, fullName: true, email: true } },
          transaction: { select: { id: true, transactionNumber: true, status: true, transactionDate: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    const withdrawalRules = this.extractSavingsRules(acctConfig?.customRules);

    const balanceMap = new Map<string, { userId: string; fullName: string; email: string; balance: Decimal }>();
    let totalAccountSavings = new Decimal(0);

    for (const r of records) {
      const amt = toDecimal(r.amount.toString());
      const signed = r.type === SavingsRecordType.DEPOSIT ? amt : amt.negated();
      totalAccountSavings = totalAccountSavings.plus(signed);

      const entry = balanceMap.get(r.userId) ?? {
        userId: r.userId,
        fullName: r.user.fullName,
        email: r.user.email,
        balance: new Decimal(0),
      };
      entry.balance = entry.balance.plus(signed);
      balanceMap.set(r.userId, entry);
    }

    const myBalance = balanceMap.get(actorUserId)?.balance ?? new Decimal(0);
    const memberBalances = Array.from(balanceMap.values())
      .filter((m) => canSeeAll || m.userId === actorUserId)
      .map((m) => ({
        userId: m.userId,
        fullName: m.fullName,
        email: m.email,
        balance: formatMoneyString(m.balance),
      }));

    return {
      financialAccountId: accountId,
      currency: context.currency,
      withdrawalRules,
      totalSavingsBalance: formatMoneyString(totalAccountSavings),
      mySavingsBalance: formatMoneyString(myBalance),
      memberBalances,
      records: canSeeAll ? records : records.filter((r) => r.userId === actorUserId),
    };
  }

  async recordSavingsDeposit(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: RecordSavingsDto,
  ) {
    this.ensureAccountActive(context);
    const targetUserId = dto.userId ?? actorUserId;
    if (
      targetUserId !== actorUserId &&
      !context.permissions.includes('MANAGE_TRANSACTIONS') &&
      !context.permissions.includes('RECORD_TRANSACTION')
    ) {
      throw new ForbiddenException('Insufficient permissions to record savings for another member.');
    }

    const amount = this.parsePositiveDecimal(dto.amount, 'Savings deposit amount');
    const assetCode = this.ledgerService.getAssetCodeForPaymentMethod(dto.paymentMethod);
    const txDate = dto.transactionDate ? new Date(dto.transactionDate) : new Date();

    return this.prisma.$transaction(
      async (tx) => {
        if (dto.idempotencyKey) {
          await this.ledgerService.acquireAccountLock(tx, accountId);
        }
        const { idempotencyKey: _ignoredKey, ...payloadForHash } = dto;
        return this.idempotency.executeInTx(tx, {
          financialAccountId: accountId,
          scope: 'SAVINGS_DEPOSIT',
          idempotencyKey: dto.idempotencyKey,
          payload: payloadForHash,
          operation: async () => {
            const ledgerTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
              financialAccountId: accountId,
              groupId: context.groupId,
              currency: context.currency,
              actorUserId,
              category: TransactionCategory.SAVINGS_DEPOSIT,
              amount,
              description: 'Member savings deposit',
              transactionDate: txDate,
              paymentMethod: dto.paymentMethod,
              externalReference: dto.paymentReference,
              idempotencyKey: dto.idempotencyKey,
              lines: [
                {
                  ledgerCode: assetCode,
                  debitAmount: amount,
                  creditAmount: new Decimal(0),
                  memo: `Savings deposit (${dto.paymentMethod})`,
                },
                {
                  ledgerCode: '2000',
                  debitAmount: new Decimal(0),
                  creditAmount: amount,
                  memo: 'Member savings liability',
                },
              ],
            });

            const record = await tx.savingsRecord.create({
              data: {
                financialAccountId: accountId,
                userId: targetUserId,
                transactionId: ledgerTx.id,
                type: SavingsRecordType.DEPOSIT,
                amount: new Prisma.Decimal(amount.toFixed(4)),
                recordedById: actorUserId,
              },
              include: {
                user: { select: { id: true, fullName: true, email: true } },
                transaction: { select: { id: true, transactionNumber: true, status: true } },
              },
            });

            await this.auditService.log(
              {
                actorUserId,
                groupId: context.groupId,
                financialAccountId: accountId,
                action: 'SAVINGS_DEPOSIT_RECORDED',
                resourceType: 'SavingsRecord',
                resourceId: record.id,
                newValues: { userId: targetUserId, amount: formatMoneyString(amount) },
              },
              tx,
            );

            return record;
          },
        });
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async getSavingsConfiguration(accountId: string): Promise<SavingsWithdrawalRules> {
    const config = await this.prisma.accountConfiguration.findUnique({
      where: { financialAccountId: accountId },
    });
    return this.extractSavingsRules(config?.customRules);
  }

  async upsertSavingsConfiguration(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: UpsertSavingsConfigurationDto,
  ): Promise<SavingsWithdrawalRules> {
    if (context.accountType !== AccountType.SAVINGS_LENDING) {
      throw new BadRequestException(
        'Savings configuration is only supported on SAVINGS_LENDING accounts.',
      );
    }
    const existing = await this.prisma.accountConfiguration.findUnique({
      where: { financialAccountId: accountId },
    });
    const current = this.extractSavingsRules(existing?.customRules);
    const minRemaining =
      dto.minRemainingBalance !== undefined
        ? toDecimal(dto.minRemainingBalance.trim())
        : toDecimal(current.minRemainingBalance);
    if (!minRemaining.isFinite() || minRemaining.isNegative()) {
      throw new BadRequestException('minRemainingBalance must be non-negative.');
    }

    const nextRules: SavingsWithdrawalRules = {
      allowWithdrawals: dto.allowWithdrawals ?? current.allowWithdrawals,
      minRemainingBalance: formatMoneyString(minRemaining),
    };

    const existingCustom =
      existing?.customRules && typeof existing.customRules === 'object'
        ? (existing.customRules as Record<string, unknown>)
        : {};
    const mergedCustom = {
      ...existingCustom,
      savings: nextRules,
    } as unknown as Prisma.InputJsonValue;

    await this.prisma.$transaction(
      async (tx) => {
        const updated = await tx.accountConfiguration.upsert({
          where: { financialAccountId: accountId },
          update: { customRules: mergedCustom },
          create: { financialAccountId: accountId, customRules: mergedCustom },
        });
        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'SAVINGS_CONFIGURATION_UPDATED',
            resourceType: 'AccountConfiguration',
            resourceId: updated.id,
            newValues: nextRules as unknown as Prisma.InputJsonValue,
          },
          tx,
        );
      },
      { maxWait: 10000, timeout: 20000 },
    );

    return nextRules;
  }

  async recordSavingsWithdrawal(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: RecordSavingsDto,
  ) {
    this.ensureAccountActive(context);
    const targetUserId = dto.userId ?? actorUserId;
    const amount = this.parsePositiveDecimal(dto.amount, 'Savings withdrawal amount');
    const assetCode = this.ledgerService.getAssetCodeForPaymentMethod(dto.paymentMethod);
    const txDate = dto.transactionDate ? new Date(dto.transactionDate) : new Date();

    const acctConfig = await this.prisma.accountConfiguration.findUnique({
      where: { financialAccountId: accountId },
    });
    const rules = this.extractSavingsRules(acctConfig?.customRules);
    if (!rules.allowWithdrawals) {
      throw new BadRequestException('Savings withdrawals are disabled in account configuration.');
    }
    const minRemaining = toDecimal(rules.minRemainingBalance);

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        const { idempotencyKey: _ignoredKey, ...payloadForHash } = dto;
        return this.idempotency.executeInTx(tx, {
          financialAccountId: accountId,
          scope: 'SAVINGS_WITHDRAWAL',
          idempotencyKey: dto.idempotencyKey,
          payload: payloadForHash,
          operation: async () => {
            const existingRecords = await tx.savingsRecord.findMany({
              where: {
                financialAccountId: accountId,
                userId: targetUserId,
                transaction: { status: TransactionStatus.POSTED },
              },
              select: { type: true, amount: true },
            });
            const currentBalance = existingRecords.reduce((acc, r) => {
              const val = toDecimal(r.amount.toString());
              return r.type === SavingsRecordType.DEPOSIT ? acc.plus(val) : acc.minus(val);
            }, new Decimal(0));

            if (currentBalance.lessThan(amount)) {
              throw new BadRequestException(
                `Insufficient savings balance (${formatMoneyString(currentBalance)}) for withdrawal of ${formatMoneyString(amount)}.`,
              );
            }
            const remainingAfter = currentBalance.minus(amount);
            if (remainingAfter.lessThan(minRemaining)) {
              throw new BadRequestException(
                `Withdrawal violates minimum remaining savings balance of ${formatMoneyString(minRemaining)}.`,
              );
            }

            const ledgerTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
              financialAccountId: accountId,
              groupId: context.groupId,
              currency: context.currency,
              actorUserId,
              category: TransactionCategory.WITHDRAWAL,
              amount,
              description: 'Member savings withdrawal',
              transactionDate: txDate,
              paymentMethod: dto.paymentMethod,
              externalReference: dto.paymentReference,
              idempotencyKey: dto.idempotencyKey,
              lines: [
                {
                  ledgerCode: '2000',
                  debitAmount: amount,
                  creditAmount: new Decimal(0),
                  memo: 'Member savings withdrawal',
                },
                {
                  ledgerCode: assetCode,
                  debitAmount: new Decimal(0),
                  creditAmount: amount,
                  memo: `Savings withdrawal payout (${dto.paymentMethod})`,
                },
              ],
            });

            const record = await tx.savingsRecord.create({
              data: {
                financialAccountId: accountId,
                userId: targetUserId,
                transactionId: ledgerTx.id,
                type: SavingsRecordType.WITHDRAWAL,
                amount: new Prisma.Decimal(amount.toFixed(4)),
                recordedById: actorUserId,
              },
              include: {
                user: { select: { id: true, fullName: true, email: true } },
                transaction: { select: { id: true, transactionNumber: true, status: true } },
              },
            });

            await this.auditService.log(
              {
                actorUserId,
                groupId: context.groupId,
                financialAccountId: accountId,
                action: 'SAVINGS_WITHDRAWAL_RECORDED',
                resourceType: 'SavingsRecord',
                resourceId: record.id,
                newValues: { userId: targetUserId, amount: formatMoneyString(amount) },
              },
              tx,
            );

            return record;
          },
        });
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  // ==========================================================================
  // LENDING CONFIGURATION & APPLICATIONS
  // ==========================================================================

  async getLoanConfiguration(accountId: string) {
    return this.prisma.loanConfiguration.findUnique({
      where: { financialAccountId: accountId },
    });
  }

  async upsertLoanConfiguration(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: UpsertLoanConfigurationDto,
  ) {
    if (context.accountType !== AccountType.SAVINGS_LENDING) {
      throw new BadRequestException(
        'Loan configuration is only supported on SAVINGS_LENDING accounts.',
      );
    }

    const rate = toDecimal(dto.monthlyInterestRate.trim());
    if (!rate.isFinite() || rate.isNegative()) {
      throw new BadRequestException('monthlyInterestRate must be non-negative.');
    }

    return this.prisma.$transaction(
      async (tx) => {
        const config = await tx.loanConfiguration.upsert({
          where: { financialAccountId: accountId },
          update: {
            monthlyInterestRate: new Prisma.Decimal(rate.toFixed(4)),
            interestMethod: dto.interestMethod ?? InterestMethod.DECLINING_PRINCIPAL_SIMPLE,
            repaymentAllocation: dto.repaymentAllocation ?? RepaymentAllocationMethod.INTEREST_FIRST,
            allowPartialRepayment: dto.allowPartialRepayment ?? true,
            roundingDecimals: dto.roundingDecimals ?? 2,
          },
          create: {
            financialAccountId: accountId,
            monthlyInterestRate: new Prisma.Decimal(rate.toFixed(4)),
            interestMethod: dto.interestMethod ?? InterestMethod.DECLINING_PRINCIPAL_SIMPLE,
            repaymentAllocation: dto.repaymentAllocation ?? RepaymentAllocationMethod.INTEREST_FIRST,
            allowPartialRepayment: dto.allowPartialRepayment ?? true,
            roundingDecimals: dto.roundingDecimals ?? 2,
          },
        });

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'LOAN_CONFIGURATION_UPDATED',
            resourceType: 'LoanConfiguration',
            resourceId: config.id,
            newValues: {
              monthlyInterestRate: rate.toFixed(4),
              interestMethod: config.interestMethod,
              repaymentAllocation: config.repaymentAllocation,
            },
          },
          tx,
        );

        return config;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async listLoanApplications(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
  ) {
    const canSeeAll = context.permissions.includes('MANAGE_LOANS');
    return this.prisma.loanApplication.findMany({
      where: {
        financialAccountId: accountId,
        ...(canSeeAll ? {} : { applicantUserId: actorUserId }),
      },
      include: {
        applicant: { select: { id: true, fullName: true, email: true } },
        reviewedBy: { select: { id: true, fullName: true } },
        loan: { select: { id: true, status: true, disbursedAt: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createLoanApplication(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: CreateLoanApplicationDto,
  ) {
    this.ensureAccountActive(context);
    if (context.accountType !== AccountType.SAVINGS_LENDING) {
      throw new BadRequestException(
        'Loan applications are only supported on SAVINGS_LENDING accounts.',
      );
    }

    const config = await this.prisma.loanConfiguration.findUnique({
      where: { financialAccountId: accountId },
    });
    if (!config) {
      throw new BadRequestException(
        'Configure loan interest rate and repayment rules before submitting applications.',
      );
    }

    const principal = this.parsePositiveDecimal(dto.requestedAmount, 'requestedAmount');
    const rate = toDecimal(config.monthlyInterestRate.toString());
    const schedule = this.buildSchedulePreview(
      principal,
      rate,
      dto.repaymentMonths,
      config.interestMethod,
      config.roundingDecimals,
      new Date(),
    );

    return this.prisma.$transaction(
      async (tx) => {
        const app = await tx.loanApplication.create({
          data: {
            financialAccountId: accountId,
            applicantUserId: actorUserId,
            requestedAmount: new Prisma.Decimal(principal.toFixed(4)),
            purpose: dto.purpose.trim(),
            repaymentMonths: dto.repaymentMonths,
            proposedSchedule: schedule as unknown as Prisma.InputJsonValue,
            status: LoanApplicationStatus.PENDING,
          },
          include: {
            applicant: { select: { id: true, fullName: true, email: true } },
          },
        });

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'LOAN_APPLICATION_SUBMITTED',
            resourceType: 'LoanApplication',
            resourceId: app.id,
            newValues: {
              requestedAmount: formatMoneyString(principal),
              repaymentMonths: dto.repaymentMonths,
            },
          },
          tx,
        );

        return app;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async reviewLoanApplication(
    accountId: string,
    applicationId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: ReviewLoanApplicationDto,
  ) {
    this.ensureAccountActive(context);
    const accountConfig = await this.prisma.accountConfiguration.findUnique({
      where: { financialAccountId: accountId },
    });
    const loanConfig = await this.prisma.loanConfiguration.findUnique({
      where: { financialAccountId: accountId },
    });

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        const app = await tx.loanApplication.findFirst({
          where: { id: applicationId, financialAccountId: accountId },
        });
        if (!app) {
          throw new NotFoundException('Loan application not found.');
        }
        if (app.status !== LoanApplicationStatus.PENDING) {
          throw new BadRequestException(
            `Loan application has already been reviewed (status: ${app.status}).`,
          );
        }
        if (app.applicantUserId === actorUserId && !accountConfig?.allowSelfApproval) {
          throw new ForbiddenException('Applicants cannot approve or reject their own loan application.');
        }
        if (dto.decision === 'APPROVED' && !loanConfig) {
          throw new BadRequestException('Loan configuration is missing for this account.');
        }

        const updatedApp = await tx.loanApplication.update({
          where: { id: app.id },
          data: {
            status:
              dto.decision === 'APPROVED'
                ? LoanApplicationStatus.APPROVED
                : LoanApplicationStatus.REJECTED,
            reviewedById: actorUserId,
            reviewedAt: new Date(),
            reviewNotes: dto.reviewNotes?.trim() || null,
          },
        });

        let createdLoan = null;
        if (dto.decision === 'APPROVED' && loanConfig) {
          createdLoan = await tx.loan.create({
            data: {
              financialAccountId: accountId,
              applicationId: app.id,
              borrowerUserId: app.applicantUserId,
              principalAmount: app.requestedAmount,
              interestRate: loanConfig.monthlyInterestRate,
              interestMethod: loanConfig.interestMethod,
              repaymentAllocation: loanConfig.repaymentAllocation,
              outstandingPrincipal: app.requestedAmount,
              outstandingInterest: new Prisma.Decimal('0.0000'),
              status: LoanStatus.ACTIVE,
            },
          });
        }

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action:
              dto.decision === 'APPROVED' ? 'LOAN_APPLICATION_APPROVED' : 'LOAN_APPLICATION_REJECTED',
            resourceType: 'LoanApplication',
            resourceId: app.id,
            newValues: {
              decision: dto.decision,
              loanId: createdLoan?.id ?? null,
            },
          },
          tx,
        );

        if (this.notificationsService && app.applicantUserId !== actorUserId) {
          await this.notificationsService.create(
            {
              userId: app.applicantUserId,
              groupId: context.groupId,
              financialAccountId: accountId,
              type: 'LOAN_DECISION',
              title:
                dto.decision === 'APPROVED'
                  ? 'Loan Application Approved'
                  : 'Loan Application Rejected',
              message:
                dto.decision === 'APPROVED'
                  ? `Your loan application for ${context.currency} ${formatMoneyString(toDecimal(app.requestedAmount.toString()))} was approved.`
                  : `Your loan application was rejected.${dto.reviewNotes ? ` Note: ${dto.reviewNotes.trim()}` : ''}`,
              metadata: { applicationId: app.id, loanId: createdLoan?.id ?? null },
            },
            tx,
          );
        }

        return { application: updatedApp, loan: createdLoan };
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  // ==========================================================================
  // LOANS: DISBURSEMENT, INTEREST & REPAYMENTS
  // ==========================================================================

  async listLoans(accountId: string, actorUserId: string, context: ActiveAccountContext) {
    const canSeeAll = context.permissions.includes('MANAGE_LOANS');
    return this.prisma.loan.findMany({
      where: {
        financialAccountId: accountId,
        ...(canSeeAll ? {} : { borrowerUserId: actorUserId }),
      },
      include: {
        borrower: { select: { id: true, fullName: true, email: true } },
        application: { select: { id: true, purpose: true, repaymentMonths: true } },
        schedules: { orderBy: { installmentNumber: 'asc' } },
        repayments: { orderBy: { repaidAt: 'desc' } },
        interestAssessments: { orderBy: { assessedAt: 'desc' } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async disburseLoan(
    accountId: string,
    loanId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: DisburseLoanDto,
  ) {
    this.ensureAccountActive(context);
    const loanConfig = await this.prisma.loanConfiguration.findUnique({
      where: { financialAccountId: accountId },
    });
    const disbursedAt = dto.disbursedAt ? new Date(dto.disbursedAt) : new Date();
    const assetCode = this.ledgerService.getAssetCodeForPaymentMethod(dto.paymentMethod);

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        const { idempotencyKey: _ignoredKey, ...payloadForHash } = dto;
        return this.idempotency.executeInTx(tx, {
          financialAccountId: accountId,
          scope: `LOAN_DISBURSE:${loanId}`,
          idempotencyKey: dto.idempotencyKey,
          payload: payloadForHash,
          operation: async () => {
            const loan = await tx.loan.findFirst({
              where: { id: loanId, financialAccountId: accountId },
              include: { application: true },
            });
        if (!loan) {
          throw new NotFoundException('Loan not found.');
        }
        if (loan.disbursedAt || loan.disbursementTransactionId) {
          throw new ConflictException('Loan has already been disbursed.');
        }

        const principal = toDecimal(loan.principalAmount.toString());
        const rate = toDecimal(loan.interestRate.toString());
        const schedule = this.buildSchedulePreview(
          principal,
          rate,
          loan.application.repaymentMonths,
          loan.interestMethod,
          loanConfig?.roundingDecimals ?? 2,
          disbursedAt,
        );
        const finalDueDate = new Date(schedule[schedule.length - 1].dueDate);

        const ledgerTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
          financialAccountId: accountId,
          groupId: context.groupId,
          currency: context.currency,
          actorUserId,
          category: TransactionCategory.LOAN_DISBURSEMENT,
          amount: principal,
          description: `Loan disbursement: ${loan.application.purpose}`,
          transactionDate: disbursedAt,
          paymentMethod: dto.paymentMethod,
          externalReference: dto.paymentReference,
          idempotencyKey: dto.idempotencyKey,
          lines: [
            {
              ledgerCode: '1200',
              debitAmount: principal,
              creditAmount: new Decimal(0),
              memo: 'Loan principal receivable',
            },
            {
              ledgerCode: assetCode,
              debitAmount: new Decimal(0),
              creditAmount: principal,
              memo: `Loan disbursement (${dto.paymentMethod})`,
            },
          ],
        });

        await tx.loanSchedule.createMany({
          data: schedule.map((item) => ({
            loanId: loan.id,
            installmentNumber: item.installmentNumber,
            dueDate: new Date(item.dueDate),
            expectedPrincipal: new Prisma.Decimal(item.expectedPrincipal),
            expectedInterest: new Prisma.Decimal(item.expectedInterest),
            status: LoanScheduleStatus.PENDING,
          })),
        });

        const updatedLoan = await tx.loan.update({
          where: { id: loan.id },
          data: {
            disbursementTransactionId: ledgerTx.id,
            disbursedAt,
            dueDate: finalDueDate,
          },
          include: {
            borrower: { select: { id: true, fullName: true, email: true } },
            schedules: { orderBy: { installmentNumber: 'asc' } },
          },
        });

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'LOAN_DISBURSED',
            resourceType: 'Loan',
            resourceId: loan.id,
            newValues: {
              principalAmount: formatMoneyString(principal),
              transactionId: ledgerTx.id,
            },
          },
          tx,
        );

        if (this.notificationsService && loan.borrowerUserId !== actorUserId) {
          await this.notificationsService.create(
            {
              userId: loan.borrowerUserId,
              groupId: context.groupId,
              financialAccountId: accountId,
              type: 'LOAN_DISBURSED',
              title: 'Loan Disbursed',
              message: `Your approved loan of ${context.currency} ${formatMoneyString(principal)} has been disbursed.`,
              metadata: { loanId: loan.id, transactionId: ledgerTx.id },
            },
            tx,
          );
        }

            return updatedLoan;
          },
        });
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async assessLoanInterest(
    accountId: string,
    loanId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: AssessInterestDto,
  ) {
    this.ensureAccountActive(context);
    const periodEnd = dto.periodEnd ? new Date(dto.periodEnd) : new Date();
    const periodStart = dto.periodStart
      ? new Date(dto.periodStart)
      : new Date(periodEnd.getTime() - 30 * 24 * 60 * 60 * 1000);

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        const loan = await tx.loan.findFirst({
          where: { id: loanId, financialAccountId: accountId },
        });
        if (!loan) {
          throw new NotFoundException('Loan not found.');
        }
        if (!loan.disbursedAt) {
          throw new BadRequestException('Cannot assess interest before loan disbursement.');
        }
        if (loan.status === LoanStatus.PAID_OFF || loan.status === LoanStatus.WRITTEN_OFF) {
          throw new BadRequestException(`Cannot assess interest on a ${loan.status} loan.`);
        }

        // Simple interest on outstanding principal (never auto-compounds unpaid interest)
        const principalBase =
          loan.interestMethod === InterestMethod.FLAT_RATE
            ? toDecimal(loan.principalAmount.toString())
            : toDecimal(loan.outstandingPrincipal.toString());
        const rate = toDecimal(loan.interestRate.toString());
        const interestAmount = principalBase
          .times(rate)
          .div(100)
          .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

        if (interestAmount.lessThanOrEqualTo(0)) {
          throw new BadRequestException('Calculated interest amount is zero.');
        }

        const ledgerTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
          financialAccountId: accountId,
          groupId: context.groupId,
          currency: context.currency,
          actorUserId,
          category: TransactionCategory.INTEREST_INCOME,
          amount: interestAmount,
          description: `Monthly interest assessment (${rate.toFixed(2)}% on ${formatMoneyString(principalBase)})`,
          transactionDate: periodEnd,
          idempotencyKey: dto.idempotencyKey,
          lines: [
            {
              ledgerCode: '1200',
              debitAmount: interestAmount,
              creditAmount: new Decimal(0),
              memo: 'Accrued loan interest receivable',
            },
            {
              ledgerCode: '4100',
              debitAmount: new Decimal(0),
              creditAmount: interestAmount,
              memo: 'Loan interest income',
            },
          ],
        });

        const assessment = await tx.interestAssessment.create({
          data: {
            loanId: loan.id,
            periodStart,
            periodEnd,
            principalBase: new Prisma.Decimal(principalBase.toFixed(4)),
            rateApplied: new Prisma.Decimal(rate.toFixed(4)),
            interestAmount: new Prisma.Decimal(interestAmount.toFixed(4)),
            transactionId: ledgerTx.id,
            assessedById: actorUserId,
          },
        });

        const nextOutstandingInterest = toDecimal(loan.outstandingInterest.toString()).plus(
          interestAmount,
        );
        await tx.loan.update({
          where: { id: loan.id },
          data: {
            outstandingInterest: new Prisma.Decimal(nextOutstandingInterest.toFixed(4)),
          },
        });

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'LOAN_INTEREST_ASSESSED',
            resourceType: 'InterestAssessment',
            resourceId: assessment.id,
            newValues: {
              loanId: loan.id,
              principalBase: formatMoneyString(principalBase),
              rateApplied: rate.toFixed(2),
              interestAmount: formatMoneyString(interestAmount),
            },
          },
          tx,
        );

        if (this.notificationsService && loan.borrowerUserId !== actorUserId) {
          await this.notificationsService.create(
            {
              userId: loan.borrowerUserId,
              groupId: context.groupId,
              financialAccountId: accountId,
              type: 'LOAN_REPAYMENT_REMINDER',
              title: 'Loan Interest Assessed',
              message: `Interest of ${context.currency} ${formatMoneyString(interestAmount)} was assessed on your loan. Outstanding interest: ${context.currency} ${formatMoneyString(nextOutstandingInterest)}.`,
              metadata: { loanId: loan.id, assessmentId: assessment.id },
            },
            tx,
          );
        }

        return assessment;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async recordLoanRepayment(
    accountId: string,
    loanId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: RecordLoanRepaymentDto,
  ) {
    this.ensureAccountActive(context);
    const amount = this.parsePositiveDecimal(dto.amount, 'Repayment amount');
    const config = await this.prisma.loanConfiguration.findUnique({
      where: { financialAccountId: accountId },
    });
    const repaidAt = dto.repaidAt ? new Date(dto.repaidAt) : new Date();
    const assetCode = this.ledgerService.getAssetCodeForPaymentMethod(dto.paymentMethod);

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        const { idempotencyKey: _ignoredKey, ...payloadForHash } = dto;
        return this.idempotency.executeInTx(tx, {
          financialAccountId: accountId,
          scope: `LOAN_REPAYMENT:${loanId}`,
          idempotencyKey: dto.idempotencyKey,
          payload: payloadForHash,
          operation: async () => {
            const loan = await tx.loan.findFirst({
              where: { id: loanId, financialAccountId: accountId },
              include: { schedules: { orderBy: { installmentNumber: 'asc' } } },
            });
        if (!loan) {
          throw new NotFoundException('Loan not found.');
        }
        if (!loan.disbursedAt) {
          throw new BadRequestException('Cannot record repayment on an undisbursed loan.');
        }
        if (loan.status === LoanStatus.PAID_OFF || loan.status === LoanStatus.WRITTEN_OFF) {
          throw new BadRequestException(`Cannot record repayment on a ${loan.status} loan.`);
        }

        const outstandingInterest = toDecimal(loan.outstandingInterest.toString());
        const outstandingPrincipal = toDecimal(loan.outstandingPrincipal.toString());
        const totalOutstanding = outstandingInterest.plus(outstandingPrincipal);

        if (config && !config.allowPartialRepayment && amount.lessThan(totalOutstanding)) {
          throw new BadRequestException('Partial repayments are disabled on this loan account.');
        }
        if (amount.greaterThan(totalOutstanding)) {
          throw new BadRequestException(
            `Repayment (${formatMoneyString(amount)}) exceeds total outstanding balance (${formatMoneyString(totalOutstanding)}).`,
          );
        }

        let allocatedToInterest = new Decimal(0);
        let allocatedToPrincipal = new Decimal(0);

        if (loan.repaymentAllocation === RepaymentAllocationMethod.INTEREST_FIRST) {
          allocatedToInterest = Decimal.min(amount, outstandingInterest);
          allocatedToPrincipal = Decimal.min(
            amount.minus(allocatedToInterest),
            outstandingPrincipal,
          );
        } else {
          allocatedToPrincipal = Decimal.min(amount, outstandingPrincipal);
          allocatedToInterest = Decimal.min(
            amount.minus(allocatedToPrincipal),
            outstandingInterest,
          );
        }

        const nextInterest = outstandingInterest.minus(allocatedToInterest);
        const nextPrincipal = outstandingPrincipal.minus(allocatedToPrincipal);
        const nextStatus =
          nextInterest.equals(0) && nextPrincipal.equals(0) ? LoanStatus.PAID_OFF : loan.status;

        const ledgerTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
          financialAccountId: accountId,
          groupId: context.groupId,
          currency: context.currency,
          actorUserId,
          category: TransactionCategory.LOAN_REPAYMENT,
          amount,
          description: `Loan repayment (Interest: ${formatMoneyString(allocatedToInterest)}, Principal: ${formatMoneyString(allocatedToPrincipal)})`,
          transactionDate: repaidAt,
          paymentMethod: dto.paymentMethod,
          externalReference: dto.paymentReference,
          idempotencyKey: dto.idempotencyKey,
          lines: [
            {
              ledgerCode: assetCode,
              debitAmount: amount,
              creditAmount: new Decimal(0),
              memo: `Loan repayment receipt (${dto.paymentMethod})`,
            },
            {
              ledgerCode: '1200',
              debitAmount: new Decimal(0),
              creditAmount: amount,
              memo: `Repayment applied: Interest ${formatMoneyString(allocatedToInterest)} / Principal ${formatMoneyString(allocatedToPrincipal)}`,
            },
          ],
        });

        const repayment = await tx.loanRepayment.create({
          data: {
            loanId: loan.id,
            transactionId: ledgerTx.id,
            totalAmount: new Prisma.Decimal(amount.toFixed(4)),
            allocatedToInterest: new Prisma.Decimal(allocatedToInterest.toFixed(4)),
            allocatedToPrincipal: new Prisma.Decimal(allocatedToPrincipal.toFixed(4)),
            recordedById: actorUserId,
            repaidAt,
          },
          include: {
            transaction: { select: { id: true, transactionNumber: true, status: true } },
          },
        });

        await tx.loan.update({
          where: { id: loan.id },
          data: {
            outstandingInterest: new Prisma.Decimal(nextInterest.toFixed(4)),
            outstandingPrincipal: new Prisma.Decimal(nextPrincipal.toFixed(4)),
            status: nextStatus,
          },
        });

        // Update schedule installments sequentially
        let remInt = allocatedToInterest;
        let remPrin = allocatedToPrincipal;
        for (const sched of loan.schedules) {
          if (sched.status === LoanScheduleStatus.PAID) continue;
          const expInt = toDecimal(sched.expectedInterest.toString());
          const paidInt = toDecimal(sched.paidInterest.toString());
          const dueInt = Decimal.max(0, expInt.minus(paidInt));
          const addInt = Decimal.min(remInt, dueInt);
          remInt = remInt.minus(addInt);

          const expPrin = toDecimal(sched.expectedPrincipal.toString());
          const paidPrin = toDecimal(sched.paidPrincipal.toString());
          const duePrin = Decimal.max(0, expPrin.minus(paidPrin));
          const addPrin = Decimal.min(remPrin, duePrin);
          remPrin = remPrin.minus(addPrin);

          const newPaidInt = paidInt.plus(addInt);
          const newPaidPrin = paidPrin.plus(addPrin);
          const schedStatus =
            newPaidInt.greaterThanOrEqualTo(expInt) &&
            newPaidPrin.greaterThanOrEqualTo(expPrin)
              ? LoanScheduleStatus.PAID
              : newPaidInt.greaterThan(0) || newPaidPrin.greaterThan(0)
                ? LoanScheduleStatus.PARTIAL
                : LoanScheduleStatus.PENDING;

          await tx.loanSchedule.update({
            where: { id: sched.id },
            data: {
              paidInterest: new Prisma.Decimal(newPaidInt.toFixed(4)),
              paidPrincipal: new Prisma.Decimal(newPaidPrin.toFixed(4)),
              status: schedStatus,
            },
          });
        }

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'LOAN_REPAYMENT_RECORDED',
            resourceType: 'LoanRepayment',
            resourceId: repayment.id,
            newValues: {
              loanId: loan.id,
              totalAmount: formatMoneyString(amount),
              allocatedToInterest: formatMoneyString(allocatedToInterest),
              allocatedToPrincipal: formatMoneyString(allocatedToPrincipal),
              loanStatus: nextStatus,
            },
          },
          tx,
        );

            return repayment;
          },
        });
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  private buildSchedulePreview(
    principal: Decimal,
    monthlyRatePercent: Decimal,
    months: number,
    method: InterestMethod,
    roundingDecimals: number,
    startDate: Date,
  ) {
    const schedule: Array<{
      installmentNumber: number;
      dueDate: string;
      expectedPrincipal: string;
      expectedInterest: string;
    }> = [];

    const baseMonthlyPrincipal = principal
      .div(months)
      .toDecimalPlaces(roundingDecimals, Decimal.ROUND_HALF_UP);
    let remainingPrincipal = principal;

    for (let i = 1; i <= months; i++) {
      const installmentPrincipal =
        i === months ? remainingPrincipal : baseMonthlyPrincipal;
      const interestBase =
        method === InterestMethod.FLAT_RATE ? principal : remainingPrincipal;
      const installmentInterest = interestBase
        .times(monthlyRatePercent)
        .div(100)
        .toDecimalPlaces(roundingDecimals, Decimal.ROUND_HALF_UP);

      const due = new Date(startDate);
      due.setMonth(due.getMonth() + i);

      schedule.push({
        installmentNumber: i,
        dueDate: due.toISOString(),
        expectedPrincipal: installmentPrincipal.toFixed(4),
        expectedInterest: installmentInterest.toFixed(4),
      });

      remainingPrincipal = Decimal.max(0, remainingPrincipal.minus(installmentPrincipal));
    }

    return schedule;
  }

  private extractSavingsRules(raw: unknown): SavingsWithdrawalRules {
    if (!raw || typeof raw !== 'object') {
      return { ...DEFAULT_SAVINGS_RULES };
    }
    const obj = raw as Record<string, unknown>;
    const savings =
      obj.savings && typeof obj.savings === 'object'
        ? (obj.savings as Record<string, unknown>)
        : obj;
    return {
      allowWithdrawals:
        typeof savings.allowWithdrawals === 'boolean'
          ? savings.allowWithdrawals
          : DEFAULT_SAVINGS_RULES.allowWithdrawals,
      minRemainingBalance:
        typeof savings.minRemainingBalance === 'string'
          ? savings.minRemainingBalance
          : DEFAULT_SAVINGS_RULES.minRemainingBalance,
    };
  }

  private ensureAccountActive(context: ActiveAccountContext) {
    if (context.accountStatus !== AccountStatus.ACTIVE) {
      throw new BadRequestException(
        `Operation not permitted on account with status ${context.accountStatus}.`,
      );
    }
  }

  private parsePositiveDecimal(raw: string, label: string): Decimal {
    const val = toDecimal(raw.trim());
    if (!val.isFinite() || !val.greaterThan(0)) {
      throw new BadRequestException(`${label} must be greater than zero.`);
    }
    return val;
  }
}
