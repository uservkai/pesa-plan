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

  async getLoanConfiguration(accountId: string, context?: ActiveAccountContext) {
    const config = await this.prisma.loanConfiguration.findUnique({
      where: { financialAccountId: accountId },
      include: {
        fundingAccount: {
          select: { id: true, name: true, accountType: true, status: true, currency: true },
        },
      },
    });
    if (!context) {
      return config;
    }

    const eligibleFundingAccounts = this.prisma.financialAccount
      ? await this.prisma.financialAccount.findMany({
          where: {
            groupId: context.groupId,
            accountType: AccountType.SHARE_SAVINGS,
            status: AccountStatus.ACTIVE,
          },
          select: { id: true, name: true, currency: true, status: true },
          orderBy: { name: 'asc' },
        })
      : [];

    const poolPosition = config?.fundingAccountId
      ? await this.computePoolAvailabilityInTx(this.prisma, config.fundingAccountId)
      : null;

    return {
      configuration: config,
      eligibleFundingAccounts,
      poolPosition,
    };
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

    if (dto.fundingAccountId) {
      const fundingAcct = await this.prisma.financialAccount.findFirst({
        where: { id: dto.fundingAccountId },
      });
      if (!fundingAcct) {
        throw new NotFoundException('Selected funding Share-Based Savings account not found.');
      }
      if (fundingAcct.groupId !== context.groupId) {
        throw new ForbiddenException(
          'Loan funding source must belong to the same group as the Savings & Loans account.',
        );
      }
      if (fundingAcct.accountType !== AccountType.SHARE_SAVINGS) {
        throw new BadRequestException(
          'Loan funding source must be a SHARE_SAVINGS account.',
        );
      }
      if (fundingAcct.status !== AccountStatus.ACTIVE) {
        throw new BadRequestException('Selected Share-Based Savings funding account must be ACTIVE.');
      }
    }

    const updatePayload: Prisma.LoanConfigurationUncheckedUpdateInput = {
      monthlyInterestRate: new Prisma.Decimal(rate.toFixed(4)),
      interestMethod: dto.interestMethod ?? InterestMethod.DECLINING_PRINCIPAL_SIMPLE,
      repaymentAllocation: dto.repaymentAllocation ?? RepaymentAllocationMethod.INTEREST_FIRST,
      allowPartialRepayment: dto.allowPartialRepayment ?? true,
      roundingDecimals: dto.roundingDecimals ?? 2,
      ...(dto.fundingAccountId !== undefined ? { fundingAccountId: dto.fundingAccountId } : {}),
      ...(dto.minMembershipDays !== undefined ? { minMembershipDays: dto.minMembershipDays } : {}),
      ...(dto.minSharesRequired !== undefined ? { minSharesRequired: dto.minSharesRequired } : {}),
      ...(dto.minContributionAmount !== undefined
        ? { minContributionAmount: new Prisma.Decimal(toDecimal(dto.minContributionAmount).toFixed(4)) }
        : {}),
      ...(dto.maxLoanAmount !== undefined
        ? {
            maxLoanAmount:
              dto.maxLoanAmount !== null
                ? new Prisma.Decimal(toDecimal(dto.maxLoanAmount).toFixed(4))
                : null,
          }
        : {}),
      ...(dto.maxLoanToShareRatio !== undefined
        ? {
            maxLoanToShareRatio:
              dto.maxLoanToShareRatio !== null
                ? new Prisma.Decimal(toDecimal(dto.maxLoanToShareRatio).toFixed(2))
                : null,
          }
        : {}),
      ...(dto.maxRepaymentMonths !== undefined ? { maxRepaymentMonths: dto.maxRepaymentMonths } : {}),
      ...(dto.requireGuarantors !== undefined ? { requireGuarantors: dto.requireGuarantors } : {}),
      ...(dto.minGuarantors !== undefined ? { minGuarantors: dto.minGuarantors } : {}),
      ...(dto.blockIfArrears !== undefined ? { blockIfArrears: dto.blockIfArrears } : {}),
      ...(dto.blockIfExistingLoan !== undefined ? { blockIfExistingLoan: dto.blockIfExistingLoan } : {}),
    };

    return this.prisma.$transaction(
      async (tx) => {
        const config = await tx.loanConfiguration.upsert({
          where: { financialAccountId: accountId },
          update: updatePayload,
          create: {
            financialAccountId: accountId,
            fundingAccountId: dto.fundingAccountId ?? null,
            monthlyInterestRate: new Prisma.Decimal(rate.toFixed(4)),
            interestMethod: dto.interestMethod ?? InterestMethod.DECLINING_PRINCIPAL_SIMPLE,
            repaymentAllocation: dto.repaymentAllocation ?? RepaymentAllocationMethod.INTEREST_FIRST,
            allowPartialRepayment: dto.allowPartialRepayment ?? true,
            roundingDecimals: dto.roundingDecimals ?? 2,
            minMembershipDays: dto.minMembershipDays ?? 0,
            minSharesRequired: dto.minSharesRequired ?? 0,
            minContributionAmount: new Prisma.Decimal(
              toDecimal(dto.minContributionAmount ?? '0').toFixed(4),
            ),
            maxLoanAmount:
              dto.maxLoanAmount !== undefined && dto.maxLoanAmount !== null
                ? new Prisma.Decimal(toDecimal(dto.maxLoanAmount).toFixed(4))
                : null,
            maxLoanToShareRatio:
              dto.maxLoanToShareRatio !== undefined && dto.maxLoanToShareRatio !== null
                ? new Prisma.Decimal(toDecimal(dto.maxLoanToShareRatio).toFixed(2))
                : null,
            maxRepaymentMonths: dto.maxRepaymentMonths ?? 24,
            requireGuarantors: dto.requireGuarantors ?? false,
            minGuarantors: dto.minGuarantors ?? 0,
            blockIfArrears: dto.blockIfArrears ?? true,
            blockIfExistingLoan: dto.blockIfExistingLoan ?? false,
          },
          include: {
            fundingAccount: {
              select: { id: true, name: true, accountType: true, status: true, currency: true },
            },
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
              fundingAccountId: config.fundingAccountId,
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
    if (config.maxRepaymentMonths && dto.repaymentMonths > config.maxRepaymentMonths) {
      throw new BadRequestException(
        `Repayment period (${dto.repaymentMonths} months) exceeds maximum allowed (${config.maxRepaymentMonths} months).`,
      );
    }
    if (config.maxLoanAmount && principal.greaterThan(toDecimal(config.maxLoanAmount.toString()))) {
      throw new BadRequestException(
        `Requested amount exceeds maximum loan limit of ${context.currency} ${formatMoneyString(toDecimal(config.maxLoanAmount.toString()))}.`,
      );
    }
    if (config.requireGuarantors && (dto.guarantorUserIds?.length ?? 0) < (config.minGuarantors ?? 1)) {
      throw new BadRequestException(
        `At least ${config.minGuarantors ?? 1} guarantor(s) are required.`,
      );
    }

    const eligibilityIssues: string[] = [];
    if (config.fundingAccountId && this.prisma.memberShareholding) {
      const holding = await this.prisma.memberShareholding.findUnique({
        where: {
          financialAccountId_userId: {
            financialAccountId: config.fundingAccountId,
            userId: actorUserId,
          },
        },
      });
      const sharesHeld = holding ? toDecimal(holding.totalShares.toString()) : new Decimal(0);
      const shareValueHeld = holding ? toDecimal(holding.totalValue.toString()) : new Decimal(0);
      const capitalHeld = holding
        ? toDecimal((holding.capitalContributed ?? 0).toString())
        : new Decimal(0);

      if (config.minSharesRequired && sharesHeld.lessThan(config.minSharesRequired)) {
        eligibilityIssues.push(
          `Minimum shareholding of ${config.minSharesRequired} shares required (current: ${sharesHeld.toFixed(2)}).`,
        );
      }
      if (
        config.minContributionAmount &&
        capitalHeld.lessThan(toDecimal(config.minContributionAmount.toString()))
      ) {
        eligibilityIssues.push(
          `Minimum capital contribution of ${context.currency} ${formatMoneyString(toDecimal(config.minContributionAmount.toString()))} required.`,
        );
      }
      if (config.maxLoanToShareRatio) {
        const ratio = toDecimal(config.maxLoanToShareRatio.toString());
        const cap = shareValueHeld.plus(capitalHeld).times(ratio);
        if (principal.greaterThan(cap)) {
          eligibilityIssues.push(
            `Requested amount exceeds ${ratio.toString()}x member share & contribution limit (${context.currency} ${formatMoneyString(cap)}).`,
          );
        }
      }
      if (config.blockIfArrears && this.prisma.contributionObligation) {
        const overdueCount = await this.prisma.contributionObligation.count({
          where: {
            financialAccountId: config.fundingAccountId,
            userId: actorUserId,
            status: 'OVERDUE',
          },
        });
        if (overdueCount > 0) {
          eligibilityIssues.push(`Member has ${overdueCount} overdue contribution obligation(s).`);
        }
      }
    }

    if (config.blockIfExistingLoan && this.prisma.loan) {
      const activeLoans = await this.prisma.loan.count({
        where: {
          financialAccountId: accountId,
          borrowerUserId: actorUserId,
          status: { in: [LoanStatus.ACTIVE, LoanStatus.OVERDUE, LoanStatus.DEFAULTED] },
        },
      });
      if (activeLoans > 0) {
        eligibilityIssues.push('Existing active loan must be cleared before applying for a new loan.');
      }
    }

    if (eligibilityIssues.length > 0) {
      throw new BadRequestException(eligibilityIssues.join(' '));
    }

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
            supportingInfo: dto.supportingInfo?.trim() || null,
            guarantorUserIds: dto.guarantorUserIds
              ? (dto.guarantorUserIds as unknown as Prisma.InputJsonValue)
              : undefined,
            eligibilitySnapshot: {
              fundingAccountId: config.fundingAccountId ?? null,
              evaluatedAt: new Date().toISOString(),
              passed: true,
            } as Prisma.InputJsonValue,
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
              fundingAccountId: config.fundingAccountId ?? null,
            },
          },
          tx,
        );

        if (this.notificationsService) {
          await this.notificationsService.notifyAccountMembers(
            accountId,
            {
              groupId: context.groupId,
              excludeUserId: actorUserId,
              requiredPermission: 'MANAGE_LOANS',
              type: 'LOAN_APPLICATION_SUBMITTED',
              title: 'New Loan Request Submitted',
              message: `A member requested a loan of ${context.currency} ${formatMoneyString(principal)} for ${dto.repaymentMonths} months.`,
              metadata: { applicationId: app.id, applicantUserId: actorUserId },
            },
            tx,
          );
        }

        return app;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async withdrawLoanApplication(
    accountId: string,
    applicationId: string,
    actorUserId: string,
    context: ActiveAccountContext,
  ) {
    this.ensureAccountActive(context);
    const app = await this.prisma.loanApplication.findFirst({
      where: { id: applicationId, financialAccountId: accountId },
    });
    if (!app) {
      throw new NotFoundException('Loan application not found.');
    }
    if (app.applicantUserId !== actorUserId) {
      throw new ForbiddenException('You can only withdraw your own loan application.');
    }
    if (
      app.status !== LoanApplicationStatus.PENDING &&
      app.status !== LoanApplicationStatus.MORE_INFO_REQUIRED
    ) {
      throw new BadRequestException(`Cannot withdraw application in status ${app.status}.`);
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.loanApplication.update({
        where: { id: app.id },
        data: { status: LoanApplicationStatus.WITHDRAWN },
      });
      await this.auditService.log(
        {
          actorUserId,
          groupId: context.groupId,
          financialAccountId: accountId,
          action: 'LOAN_APPLICATION_WITHDRAWN',
          resourceType: 'LoanApplication',
          resourceId: app.id,
        },
        tx,
      );
      return updated;
    });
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
        if (
          app.status !== LoanApplicationStatus.PENDING &&
          app.status !== LoanApplicationStatus.MORE_INFO_REQUIRED
        ) {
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

        if (dto.decision === 'APPROVED' && loanConfig?.fundingAccountId) {
          const pool = await this.computePoolAvailabilityInTx(tx, loanConfig.fundingAccountId);
          const reqAmt = toDecimal(app.requestedAmount.toString());
          if (pool.maxIndividualLoan && reqAmt.greaterThan(toDecimal(pool.maxIndividualLoan))) {
            throw new BadRequestException(
              `Requested amount exceeds pool maximum individual loan limit (${context.currency} ${pool.maxIndividualLoan}).`,
            );
          }
          if (reqAmt.greaterThan(toDecimal(pool.availableForNewLoans))) {
            throw new BadRequestException(
              `Insufficient available funds in linked Share-Based Savings pool (${context.currency} ${pool.availableForNewLoans} available).`,
            );
          }
        }

        const nextStatus =
          dto.decision === 'APPROVED'
            ? LoanApplicationStatus.APPROVED
            : dto.decision === 'MORE_INFO_REQUIRED'
              ? LoanApplicationStatus.MORE_INFO_REQUIRED
              : LoanApplicationStatus.REJECTED;

        const updatedApp = await tx.loanApplication.update({
          where: { id: app.id },
          data: {
            status: nextStatus,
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
              fundingAccountId: loanConfig.fundingAccountId ?? null,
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

        let poolDisbursementTxId: string | null = null;
        let ledgerTx;

        if (loan.fundingAccountId) {
          // Lock funding pool as well (deterministic ordering prevents deadlocks)
          if (loan.fundingAccountId !== accountId) {
            await this.ledgerService.acquireAccountLock(tx, loan.fundingAccountId);
          }
          const pool = await this.computePoolAvailabilityInTx(tx, loan.fundingAccountId, loan.id);
          if (principal.greaterThan(toDecimal(pool.cashAvailable).minus(toDecimal(pool.requiredReserves)))) {
            throw new BadRequestException(
              `Insufficient available cash in Share-Based Savings pool (${context.currency} ${pool.availableForNewLoans} available after reserves).`,
            );
          }

          // Post cash outflow & loan receivable on the Share-Based Savings funding pool
          const poolTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
            financialAccountId: loan.fundingAccountId,
            groupId: context.groupId,
            currency: context.currency,
            actorUserId,
            category: TransactionCategory.LOAN_DISBURSEMENT,
            amount: principal,
            description: `Pool loan disbursement (${loan.application.purpose})`,
            transactionDate: disbursedAt,
            paymentMethod: dto.paymentMethod,
            externalReference: dto.paymentReference,
            idempotencyKey: dto.idempotencyKey ? `pool:${dto.idempotencyKey}` : undefined,
            lines: [
              {
                ledgerCode: '1210',
                debitAmount: principal,
                creditAmount: new Decimal(0),
                memo: 'Pool loan principal receivable',
              },
              {
                ledgerCode: assetCode,
                debitAmount: new Decimal(0),
                creditAmount: principal,
                memo: `Pool loan disbursement (${dto.paymentMethod})`,
              },
            ],
          });
          poolDisbursementTxId = poolTx.id;

          // Post non-cash inter-account receivable/payable on Savings & Loans (avoids duplicate cash movement)
          ledgerTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
            financialAccountId: accountId,
            groupId: context.groupId,
            currency: context.currency,
            actorUserId,
            category: TransactionCategory.LOAN_DISBURSEMENT,
            amount: principal,
            description: `Loan disbursement funded by Share-Based Savings pool: ${loan.application.purpose}`,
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
                ledgerCode: '2210',
                debitAmount: new Decimal(0),
                creditAmount: principal,
                memo: `Funded by Share-Based Savings pool (${loan.fundingAccountId})`,
              },
            ],
          });
        } else {
          ledgerTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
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
        }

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
            ...(poolDisbursementTxId ? { poolDisbursementTxId } : {}),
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
              ledgerCode: loan.fundingAccountId ? '2210' : '4100',
              debitAmount: new Decimal(0),
              creditAmount: interestAmount,
              memo: loan.fundingAccountId
                ? `Accrued interest payable to Share-Based Savings pool (${loan.fundingAccountId})`
                : 'Loan interest income',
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
        const outstandingPenalties = toDecimal((loan.outstandingPenalties ?? 0).toString());
        const totalOutstanding = outstandingInterest
          .plus(outstandingPrincipal)
          .plus(outstandingPenalties);

        if (config && !config.allowPartialRepayment && amount.lessThan(totalOutstanding)) {
          throw new BadRequestException('Partial repayments are disabled on this loan account.');
        }
        if (amount.greaterThan(totalOutstanding)) {
          throw new BadRequestException(
            `Repayment (${formatMoneyString(amount)}) exceeds total outstanding balance (${formatMoneyString(totalOutstanding)}).`,
          );
        }

        let remainingRepay = amount;
        const allocatedToPenalties = Decimal.min(remainingRepay, outstandingPenalties);
        remainingRepay = remainingRepay.minus(allocatedToPenalties);

        let allocatedToInterest = new Decimal(0);
        let allocatedToPrincipal = new Decimal(0);

        if (loan.repaymentAllocation === RepaymentAllocationMethod.INTEREST_FIRST) {
          allocatedToInterest = Decimal.min(remainingRepay, outstandingInterest);
          allocatedToPrincipal = Decimal.min(
            remainingRepay.minus(allocatedToInterest),
            outstandingPrincipal,
          );
        } else {
          allocatedToPrincipal = Decimal.min(remainingRepay, outstandingPrincipal);
          allocatedToInterest = Decimal.min(
            remainingRepay.minus(allocatedToPrincipal),
            outstandingInterest,
          );
        }

        const nextPenalties = outstandingPenalties.minus(allocatedToPenalties);
        const nextInterest = outstandingInterest.minus(allocatedToInterest);
        const nextPrincipal = outstandingPrincipal.minus(allocatedToPrincipal);
        const nextStatus =
          nextInterest.equals(0) && nextPrincipal.equals(0) && nextPenalties.equals(0)
            ? LoanStatus.PAID_OFF
            : loan.status;

        let poolRepaymentTxId: string | null = null;
        let ledgerTx;

        if (loan.fundingAccountId) {
          if (loan.fundingAccountId !== accountId) {
            await this.ledgerService.acquireAccountLock(tx, loan.fundingAccountId);
          }
          const poolLines: Array<{
            ledgerCode: string;
            debitAmount: Decimal;
            creditAmount: Decimal;
            memo?: string;
          }> = [
            {
              ledgerCode: assetCode,
              debitAmount: amount,
              creditAmount: new Decimal(0),
              memo: `Loan repayment receipt into investment pool (${dto.paymentMethod})`,
            },
          ];
          if (allocatedToPrincipal.greaterThan(0)) {
            poolLines.push({
              ledgerCode: '1210',
              debitAmount: new Decimal(0),
              creditAmount: allocatedToPrincipal,
              memo: 'Loan principal restored to pool (not income)',
            });
          }
          if (allocatedToInterest.greaterThan(0)) {
            poolLines.push({
              ledgerCode: '4100',
              debitAmount: new Decimal(0),
              creditAmount: allocatedToInterest,
              memo: 'Loan interest income received by pool',
            });
          }
          if (allocatedToPenalties.greaterThan(0)) {
            poolLines.push({
              ledgerCode: '4200',
              debitAmount: new Decimal(0),
              creditAmount: allocatedToPenalties,
              memo: 'Loan penalty income collected by pool',
            });
          }

          const poolTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
            financialAccountId: loan.fundingAccountId,
            groupId: context.groupId,
            currency: context.currency,
            actorUserId,
            category: TransactionCategory.LOAN_REPAYMENT,
            amount,
            description: `Pool loan repayment (Principal: ${formatMoneyString(allocatedToPrincipal)}, Interest: ${formatMoneyString(allocatedToInterest)}, Penalties: ${formatMoneyString(allocatedToPenalties)})`,
            transactionDate: repaidAt,
            paymentMethod: dto.paymentMethod,
            externalReference: dto.paymentReference,
            idempotencyKey: dto.idempotencyKey ? `pool:${dto.idempotencyKey}` : undefined,
            lines: poolLines,
          });
          poolRepaymentTxId = poolTx.id;

          ledgerTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
            financialAccountId: accountId,
            groupId: context.groupId,
            currency: context.currency,
            actorUserId,
            category: TransactionCategory.LOAN_REPAYMENT,
            amount,
            description: `Loan repayment to Share-Based Savings pool (Interest: ${formatMoneyString(allocatedToInterest)}, Principal: ${formatMoneyString(allocatedToPrincipal)})`,
            transactionDate: repaidAt,
            paymentMethod: dto.paymentMethod,
            externalReference: dto.paymentReference,
            idempotencyKey: dto.idempotencyKey,
            lines: [
              {
                ledgerCode: '2210',
                debitAmount: amount,
                creditAmount: new Decimal(0),
                memo: 'Due to funding pool reduced by borrower repayment',
              },
              {
                ledgerCode: '1200',
                debitAmount: new Decimal(0),
                creditAmount: amount,
                memo: `Repayment applied: Interest ${formatMoneyString(allocatedToInterest)} / Principal ${formatMoneyString(allocatedToPrincipal)}`,
              },
            ],
          });
        } else {
          ledgerTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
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
        }

        const repayment = await tx.loanRepayment.create({
          data: {
            loanId: loan.id,
            transactionId: ledgerTx.id,
            ...(poolRepaymentTxId ? { poolRepaymentTxId } : {}),
            totalAmount: new Prisma.Decimal(amount.toFixed(4)),
            allocatedToInterest: new Prisma.Decimal(allocatedToInterest.toFixed(4)),
            allocatedToPrincipal: new Prisma.Decimal(allocatedToPrincipal.toFixed(4)),
            allocatedToPenalties: new Prisma.Decimal(allocatedToPenalties.toFixed(4)),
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
            ...(allocatedToPenalties.greaterThan(0)
              ? { outstandingPenalties: new Prisma.Decimal(nextPenalties.toFixed(4)) }
              : {}),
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

  private async computePoolAvailabilityInTx(
    client: Prisma.TransactionClient | PrismaService,
    fundingAccountId: string,
    excludePendingLoanId?: string,
  ) {
    const [shareConfig, fundedLoans, cashLedgerAccounts] = await Promise.all([
      client.shareConfiguration
        ? client.shareConfiguration.findUnique({ where: { financialAccountId: fundingAccountId } })
        : Promise.resolve(null),
      client.loan
        ? client.loan.findMany({
            where: {
              fundingAccountId,
              status: { in: [LoanStatus.ACTIVE, LoanStatus.OVERDUE, LoanStatus.DEFAULTED] },
            },
            select: {
              id: true,
              principalAmount: true,
              outstandingPrincipal: true,
              outstandingInterest: true,
              disbursedAt: true,
            },
          })
        : Promise.resolve([]),
      client.ledgerAccount
        ? client.ledgerAccount.findMany({
            where: { financialAccountId: fundingAccountId, code: { in: ['1000', '1100'] } },
            select: { id: true },
          })
        : Promise.resolve([]),
    ]);

    let cashAvailable = new Decimal(0);
    if (cashLedgerAccounts.length > 0 && client.journalLine) {
      const grouped = await client.journalLine.groupBy({
        by: ['ledgerAccountId'],
        where: { ledgerAccountId: { in: cashLedgerAccounts.map((a) => a.id) } },
        _sum: { debitAmount: true, creditAmount: true },
      });
      for (const row of grouped) {
        const d = toDecimal(row._sum.debitAmount?.toString() ?? '0');
        const c = toDecimal(row._sum.creditAmount?.toString() ?? '0');
        cashAvailable = cashAvailable.plus(d.minus(c));
      }
    }

    let outstandingLoanPrincipal = new Decimal(0);
    let pendingDisbursements = new Decimal(0);
    for (const l of fundedLoans) {
      if (!l.disbursedAt) {
        if (l.id !== excludePendingLoanId) {
          pendingDisbursements = pendingDisbursements.plus(toDecimal(l.principalAmount.toString()));
        }
      } else {
        outstandingLoanPrincipal = outstandingLoanPrincipal.plus(
          toDecimal(l.outstandingPrincipal.toString()),
        );
      }
    }

    const totalPoolPosition = cashAvailable.plus(outstandingLoanPrincipal);
    const reservePct = shareConfig?.liquidityReservePercent
      ? toDecimal(shareConfig.liquidityReservePercent.toString())
      : new Decimal(10);
    const minReserve = shareConfig?.minLiquidityReserve
      ? toDecimal(shareConfig.minLiquidityReserve.toString())
      : new Decimal(0);
    const requiredReserves = Decimal.max(
      minReserve,
      totalPoolPosition.times(reservePct).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
    );
    const maxLendingPct = shareConfig?.maxLendingPercent
      ? toDecimal(shareConfig.maxLendingPercent.toString())
      : new Decimal(80);
    const maxLendablePool = totalPoolPosition
      .times(maxLendingPct)
      .div(100)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const currentExposure = outstandingLoanPrincipal.plus(pendingDisbursements);
    let availableByExposure = Decimal.max(0, maxLendablePool.minus(currentExposure));
    if (
      shareConfig?.totalLendingExposureLimit !== null &&
      shareConfig?.totalLendingExposureLimit !== undefined
    ) {
      availableByExposure = Decimal.min(
        availableByExposure,
        Decimal.max(
          0,
          toDecimal(shareConfig.totalLendingExposureLimit.toString()).minus(currentExposure),
        ),
      );
    }
    const availableByCash = Decimal.max(
      0,
      cashAvailable.minus(requiredReserves).minus(pendingDisbursements),
    );
    const availableForNewLoans = Decimal.min(availableByCash, availableByExposure);

    return {
      totalPoolPosition: formatMoneyString(totalPoolPosition),
      cashAvailable: formatMoneyString(cashAvailable),
      outstandingLoanPrincipal: formatMoneyString(outstandingLoanPrincipal),
      pendingDisbursements: formatMoneyString(pendingDisbursements),
      requiredReserves: formatMoneyString(requiredReserves),
      availableForNewLoans: formatMoneyString(availableForNewLoans),
      maxIndividualLoan: shareConfig?.maxIndividualLoan
        ? formatMoneyString(toDecimal(shareConfig.maxIndividualLoan.toString()))
        : null,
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
