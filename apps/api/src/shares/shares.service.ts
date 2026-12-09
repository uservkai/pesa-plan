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
  ContributionFrequency,
  DistributionMethod,
  DistributionStatus,
  InvestmentPeriodDuration,
  InvestmentPeriodStatus,
  LedgerAccountCategory,
  LoanStatus,
  ObligationStatus,
  PaymentMethod,
  PenaltyStatus,
  PenaltyType,
  Prisma,
  SettlementPaymentStatus,
  ShareMembershipStatus,
  ShareTransactionStatus,
  ShareTransactionType,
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
  ApproveDistributionDto,
  CompleteRedemptionDto,
  CreateDistributionDto,
  CreateInvestmentPeriodDto,
  PurchaseSharesDto,
  RecordInvestmentIncomeDto,
  RedeemSharesDto,
  ReviewShareTransactionDto,
  TransferSharesDto,
  UpdateInvestmentPeriodDto,
  UpdateMemberShareStatusDto,
  UpsertShareConfigurationDto,
} from './dto/shares.dto';
import {
  calculateTimeWeightedShareMonths,
  computeInvestmentPeriodEndDate,
} from './shares-schedule.util';

@Injectable()
export class SharesService {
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

  async getShareSummary(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
  ) {
    const [config, shareholdings, ledgerSummary, periods, obligations, penalties, fundedLoans] =
      await Promise.all([
        this.prisma.shareConfiguration.findUnique({ where: { financialAccountId: accountId } }),
        this.prisma.memberShareholding.findMany({
          where: { financialAccountId: accountId },
          include: { user: { select: { id: true, fullName: true, email: true } } },
          orderBy: { totalShares: 'desc' },
        }),
        this.ledgerService.getAccountLedgerSummary(accountId),
        this.prisma.investmentPeriod
          ? this.prisma.investmentPeriod.findMany({
              where: { financialAccountId: accountId },
              orderBy: { startDate: 'desc' },
            })
          : Promise.resolve([]),
        this.prisma.contributionObligation
          ? this.prisma.contributionObligation.findMany({
              where: { financialAccountId: accountId },
              select: {
                userId: true,
                expectedAmount: true,
                paidAmount: true,
                penaltyAssessed: true,
                penaltyPaid: true,
                penaltyWaived: true,
                status: true,
                isPrepaid: true,
              },
            })
          : Promise.resolve([]),
        this.prisma.obligationPenalty
          ? this.prisma.obligationPenalty.findMany({
              where: { financialAccountId: accountId },
              select: { userId: true, amount: true, collectedAmount: true, status: true },
            })
          : Promise.resolve([]),
        this.prisma.loan
          ? this.prisma.loan.findMany({
              where: {
                fundingAccountId: accountId,
                status: { in: [LoanStatus.ACTIVE, LoanStatus.OVERDUE, LoanStatus.DEFAULTED] },
              },
              select: {
                id: true,
                borrowerUserId: true,
                principalAmount: true,
                outstandingPrincipal: true,
                outstandingInterest: true,
                outstandingPenalties: true,
                disbursedAt: true,
              },
            })
          : Promise.resolve([]),
      ]);

    let totalShares = new Decimal(0);
    let totalShareValue = new Decimal(0);
    let totalCapitalContributed = new Decimal(0);
    for (const sh of shareholdings) {
      totalShares = totalShares.plus(toDecimal(sh.totalShares.toString()));
      totalShareValue = totalShareValue.plus(toDecimal(sh.totalValue.toString()));
      if (sh.capitalContributed !== undefined && sh.capitalContributed !== null) {
        totalCapitalContributed = totalCapitalContributed.plus(
          toDecimal(sh.capitalContributed.toString()),
        );
      }
    }

    const canSeeAll =
      context.permissions.includes('MANAGE_SHARES') ||
      context.permissions.includes('VIEW_MEMBER_CONTRIBUTIONS');

    // Aggregate per-member obligation, penalty, and linked loan metrics
    const memberStats = new Map<
      string,
      {
        totalObligations: Decimal;
        amountPaid: Decimal;
        outstandingObligations: Decimal;
        arrears: Decimal;
        penaltiesAssessed: Decimal;
        penaltiesCollected: Decimal;
        amountPaidInAdvance: Decimal;
        linkedLoanBalance: Decimal;
      }
    >();

    const ensureStat = (uid: string) => {
      let s = memberStats.get(uid);
      if (!s) {
        s = {
          totalObligations: new Decimal(0),
          amountPaid: new Decimal(0),
          outstandingObligations: new Decimal(0),
          arrears: new Decimal(0),
          penaltiesAssessed: new Decimal(0),
          penaltiesCollected: new Decimal(0),
          amountPaidInAdvance: new Decimal(0),
          linkedLoanBalance: new Decimal(0),
        };
        memberStats.set(uid, s);
      }
      return s;
    };

    for (const ob of obligations) {
      const s = ensureStat(ob.userId);
      const exp = toDecimal(ob.expectedAmount.toString());
      const paid = toDecimal(ob.paidAmount.toString());
      const out = Decimal.max(0, exp.minus(paid));
      s.totalObligations = s.totalObligations.plus(exp);
      s.amountPaid = s.amountPaid.plus(paid);
      s.outstandingObligations = s.outstandingObligations.plus(out);
      if (ob.status === ObligationStatus.OVERDUE) {
        s.arrears = s.arrears.plus(out);
      }
      if (ob.status === ObligationStatus.PAID_IN_ADVANCE || ob.isPrepaid) {
        s.amountPaidInAdvance = s.amountPaidInAdvance.plus(paid);
      }
    }

    for (const pen of penalties) {
      const s = ensureStat(pen.userId);
      s.penaltiesAssessed = s.penaltiesAssessed.plus(toDecimal(pen.amount.toString()));
      s.penaltiesCollected = s.penaltiesCollected.plus(toDecimal(pen.collectedAmount.toString()));
    }

    for (const loan of fundedLoans) {
      const s = ensureStat(loan.borrowerUserId);
      const bal = toDecimal(loan.outstandingPrincipal.toString())
        .plus(toDecimal(loan.outstandingInterest.toString()))
        .plus(toDecimal((loan.outstandingPenalties ?? 0).toString()));
      s.linkedLoanBalance = s.linkedLoanBalance.plus(bal);
    }

    const enrichedShareholdings = shareholdings
      .filter((s) => canSeeAll || s.userId === actorUserId)
      .map((s) => {
        const st = ensureStat(s.userId);
        return {
          ...s,
          obligationsSummary: {
            totalObligations: formatMoneyString(st.totalObligations),
            amountPaid: formatMoneyString(st.amountPaid),
            outstandingObligations: formatMoneyString(st.outstandingObligations),
            arrears: formatMoneyString(st.arrears),
            penaltiesAssessed: formatMoneyString(st.penaltiesAssessed),
            penaltiesCollected: formatMoneyString(st.penaltiesCollected),
            amountPaidInAdvance: formatMoneyString(
              st.amountPaidInAdvance.plus(toDecimal((s.unappliedCredit ?? 0).toString())),
            ),
            linkedLoanBalance: formatMoneyString(st.linkedLoanBalance),
          },
        };
      });

    const myHolding = shareholdings.find((s) => s.userId === actorUserId);
    const poolPosition = this.computePoolPositionFromData(config, ledgerSummary, fundedLoans);
    const activePeriod =
      periods.find((p) => p.status === InvestmentPeriodStatus.ACTIVE) ?? periods[0] ?? null;

    return {
      financialAccountId: accountId,
      currency: context.currency,
      configuration: config,
      activePeriod,
      periods,
      totalShares: totalShares.toFixed(2),
      totalShareValue: formatMoneyString(totalShareValue),
      totalCapitalContributed: formatMoneyString(totalCapitalContributed),
      recordedBalance: ledgerSummary.recordedBalance,
      poolPosition,
      myShares: myHolding ? toDecimal(myHolding.totalShares.toString()).toFixed(2) : '0.00',
      myShareValue: myHolding
        ? formatMoneyString(myHolding.totalValue.toString())
        : '0.00',
      shareholdings: enrichedShareholdings,
    };
  }

  async getPoolPosition(accountId: string) {
    const [config, ledgerSummary, fundedLoans] = await Promise.all([
      this.prisma.shareConfiguration.findUnique({ where: { financialAccountId: accountId } }),
      this.ledgerService.getAccountLedgerSummary(accountId),
      this.prisma.loan.findMany({
        where: {
          fundingAccountId: accountId,
          status: { in: [LoanStatus.ACTIVE, LoanStatus.OVERDUE, LoanStatus.DEFAULTED] },
        },
        select: {
          id: true,
          borrowerUserId: true,
          principalAmount: true,
          outstandingPrincipal: true,
          outstandingInterest: true,
          outstandingPenalties: true,
          disbursedAt: true,
        },
      }),
    ]);

    return this.computePoolPositionFromData(config, ledgerSummary, fundedLoans);
  }

  private computePoolPositionFromData(
    config: {
      liquidityReservePercent?: Prisma.Decimal;
      minLiquidityReserve?: Prisma.Decimal;
      maxLendingPercent?: Prisma.Decimal;
      maxIndividualLoan?: Prisma.Decimal | null;
      totalLendingExposureLimit?: Prisma.Decimal | null;
    } | null,
    ledgerSummary: {
      recordedBalance: string;
      accounts?: Array<{ code: string; balance: string; category?: LedgerAccountCategory }>;
    },
    fundedLoans: Array<{
      principalAmount: Prisma.Decimal;
      outstandingPrincipal: Prisma.Decimal;
      outstandingInterest: Prisma.Decimal;
      outstandingPenalties?: Prisma.Decimal;
      disbursedAt: Date | null;
    }>,
  ) {
    const accounts = ledgerSummary.accounts ?? [];
    const cashAccounts = accounts.filter((a) => a.code === '1000' || a.code === '1100');
    const cashAvailable =
      cashAccounts.length > 0
        ? cashAccounts.reduce((acc, a) => acc.plus(toDecimal(a.balance)), new Decimal(0))
        : toDecimal(ledgerSummary.recordedBalance);

    let outstandingLoanPrincipal = new Decimal(0);
    let outstandingLoanInterest = new Decimal(0);
    let outstandingLoanPenalties = new Decimal(0);
    let pendingDisbursements = new Decimal(0);

    for (const loan of fundedLoans) {
      if (!loan.disbursedAt) {
        pendingDisbursements = pendingDisbursements.plus(
          toDecimal(loan.principalAmount.toString()),
        );
      } else {
        outstandingLoanPrincipal = outstandingLoanPrincipal.plus(
          toDecimal(loan.outstandingPrincipal.toString()),
        );
        outstandingLoanInterest = outstandingLoanInterest.plus(
          toDecimal(loan.outstandingInterest.toString()),
        );
        outstandingLoanPenalties = outstandingLoanPenalties.plus(
          toDecimal((loan.outstandingPenalties ?? 0).toString()),
        );
      }
    }

    const totalPoolPosition = cashAvailable.plus(outstandingLoanPrincipal);
    const reservePct = config?.liquidityReservePercent
      ? toDecimal(config.liquidityReservePercent.toString())
      : new Decimal(10);
    const minReserve = config?.minLiquidityReserve
      ? toDecimal(config.minLiquidityReserve.toString())
      : new Decimal(0);
    const pctReserve = totalPoolPosition
      .times(reservePct)
      .div(100)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const requiredReserves = Decimal.max(minReserve, pctReserve);

    const maxLendingPct = config?.maxLendingPercent
      ? toDecimal(config.maxLendingPercent.toString())
      : new Decimal(80);
    const maxLendablePool = totalPoolPosition
      .times(maxLendingPct)
      .div(100)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

    const currentExposure = outstandingLoanPrincipal.plus(pendingDisbursements);
    let availableByExposure = Decimal.max(0, maxLendablePool.minus(currentExposure));
    if (config?.totalLendingExposureLimit !== null && config?.totalLendingExposureLimit !== undefined) {
      const hardCap = toDecimal(config.totalLendingExposureLimit.toString());
      availableByExposure = Decimal.min(
        availableByExposure,
        Decimal.max(0, hardCap.minus(currentExposure)),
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
      outstandingLoanInterest: formatMoneyString(outstandingLoanInterest),
      outstandingLoanPenalties: formatMoneyString(outstandingLoanPenalties),
      pendingDisbursements: formatMoneyString(pendingDisbursements),
      requiredReserves: formatMoneyString(requiredReserves),
      availableForNewLoans: formatMoneyString(availableForNewLoans),
      maxIndividualLoan: config?.maxIndividualLoan
        ? formatMoneyString(toDecimal(config.maxIndividualLoan.toString()))
        : null,
    };
  }

  async upsertConfiguration(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: UpsertShareConfigurationDto,
  ) {
    if (context.accountType !== AccountType.SHARE_SAVINGS) {
      throw new BadRequestException(
        'Share configuration is only supported on SHARE_SAVINGS accounts.',
      );
    }

    const shareValue = this.parsePositiveDecimal(dto.shareValue, 'shareValue');
    if (
      dto.maxShares !== undefined &&
      dto.maxShares !== null &&
      dto.minShares !== undefined &&
      dto.maxShares < dto.minShares
    ) {
      throw new BadRequestException('maxShares cannot be less than minShares.');
    }

    const data: Prisma.ShareConfigurationUncheckedCreateInput = {
      financialAccountId: accountId,
      shareValue: new Prisma.Decimal(shareValue.toFixed(4)),
      minShares: dto.minShares ?? 1,
      maxShares: dto.maxShares ?? null,
      allowMemberSelfPurchase: dto.allowMemberSelfPurchase ?? false,
      requirePurchaseApproval: dto.requirePurchaseApproval ?? true,
      investmentPeriodDuration: dto.investmentPeriodDuration ?? InvestmentPeriodDuration.ANNUALLY,
      contributionAmount:
        dto.contributionAmount !== undefined && dto.contributionAmount !== null
          ? new Prisma.Decimal(toDecimal(dto.contributionAmount).toFixed(4))
          : null,
      contributionFrequency: dto.contributionFrequency ?? ContributionFrequency.MONTHLY,
      contributionDueDay: dto.contributionDueDay ?? 1,
      contributionCustomIntervalDays: dto.contributionCustomIntervalDays ?? null,
      contributionGraceDays: dto.contributionGraceDays ?? 5,
      allowMemberPaymentSubmission: dto.allowMemberPaymentSubmission ?? false,
      requirePaymentVerification: dto.requirePaymentVerification ?? true,
      penaltiesEnabled: dto.penaltiesEnabled ?? false,
      penaltyType: dto.penaltyType ?? PenaltyType.FIXED,
      penaltyAmount:
        dto.penaltyAmount !== undefined
          ? new Prisma.Decimal(toDecimal(dto.penaltyAmount).toFixed(4))
          : new Prisma.Decimal('0.0000'),
      penaltyRecurring: dto.penaltyRecurring ?? false,
      penaltyMaxCap:
        dto.penaltyMaxCap !== undefined && dto.penaltyMaxCap !== null
          ? new Prisma.Decimal(toDecimal(dto.penaltyMaxCap).toFixed(4))
          : null,
      penaltyOnPartialPayment: dto.penaltyOnPartialPayment ?? true,
      penaltyCompounding: dto.penaltyCompounding ?? false,
      allowTransfer: dto.allowTransfer ?? false,
      allowRedemption: dto.allowRedemption ?? false,
      minHoldingPeriodDays: dto.minHoldingPeriodDays ?? 0,
      redemptionNoticeDays: dto.redemptionNoticeDays ?? 0,
      allowPartialRedemption: dto.allowPartialRedemption ?? true,
      distributionMethod: dto.distributionMethod ?? DistributionMethod.TIME_WEIGHTED_SHARES,
      liquidityReservePercent:
        dto.liquidityReservePercent !== undefined
          ? new Prisma.Decimal(toDecimal(dto.liquidityReservePercent).toFixed(2))
          : new Prisma.Decimal('10.00'),
      minLiquidityReserve:
        dto.minLiquidityReserve !== undefined
          ? new Prisma.Decimal(toDecimal(dto.minLiquidityReserve).toFixed(4))
          : new Prisma.Decimal('0.0000'),
      maxLendingPercent:
        dto.maxLendingPercent !== undefined
          ? new Prisma.Decimal(toDecimal(dto.maxLendingPercent).toFixed(2))
          : new Prisma.Decimal('80.00'),
      maxIndividualLoan:
        dto.maxIndividualLoan !== undefined && dto.maxIndividualLoan !== null
          ? new Prisma.Decimal(toDecimal(dto.maxIndividualLoan).toFixed(4))
          : null,
      totalLendingExposureLimit:
        dto.totalLendingExposureLimit !== undefined && dto.totalLendingExposureLimit !== null
          ? new Prisma.Decimal(toDecimal(dto.totalLendingExposureLimit).toFixed(4))
          : null,
      offsetPrincipal: dto.offsetPrincipal ?? true,
      offsetInterest: dto.offsetInterest ?? true,
      offsetPenalties: dto.offsetPenalties ?? true,
      requireOffsetApproval: dto.requireOffsetApproval ?? true,
    };

    const { financialAccountId: _fid, ...updateData } = data;

    return this.prisma.$transaction(
      async (tx) => {
        const config = await tx.shareConfiguration.upsert({
          where: { financialAccountId: accountId },
          update: updateData,
          create: data,
        });

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'SHARE_CONFIGURATION_UPDATED',
            resourceType: 'ShareConfiguration',
            resourceId: config.id,
            newValues: {
              shareValue: formatMoneyString(shareValue),
              minShares: config.minShares,
              maxShares: config.maxShares,
              allowMemberSelfPurchase: config.allowMemberSelfPurchase,
              allowRedemption: config.allowRedemption,
              allowTransfer: config.allowTransfer,
              distributionMethod: config.distributionMethod,
            },
          },
          tx,
        );

        return config;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async listInvestmentPeriods(accountId: string) {
    return this.prisma.investmentPeriod.findMany({
      where: { financialAccountId: accountId },
      orderBy: { startDate: 'desc' },
    });
  }

  async createInvestmentPeriod(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: CreateInvestmentPeriodDto,
  ) {
    this.ensureActiveShareAccount(context);
    const startDate = new Date(dto.startDate);
    if (Number.isNaN(startDate.getTime())) {
      throw new BadRequestException('Invalid startDate.');
    }
    const durationType = dto.durationType ?? InvestmentPeriodDuration.ANNUALLY;
    const endDate = computeInvestmentPeriodEndDate(
      startDate,
      durationType,
      dto.endDate ? new Date(dto.endDate) : undefined,
    );
    if (endDate.getTime() <= startDate.getTime()) {
      throw new BadRequestException('endDate must be after startDate.');
    }

    const now = new Date();
    const status =
      startDate.getTime() > now.getTime()
        ? InvestmentPeriodStatus.UPCOMING
        : InvestmentPeriodStatus.ACTIVE;

    return this.prisma.$transaction(async (tx) => {
      const period = await tx.investmentPeriod.create({
        data: {
          financialAccountId: accountId,
          name: dto.name.trim(),
          durationType,
          startDate,
          endDate,
          status,
          distributionMethod: dto.distributionMethod ?? DistributionMethod.TIME_WEIGHTED_SHARES,
        },
      });

      await this.auditService.log(
        {
          actorUserId,
          groupId: context.groupId,
          financialAccountId: accountId,
          action: 'INVESTMENT_PERIOD_CREATED',
          resourceType: 'InvestmentPeriod',
          resourceId: period.id,
          newValues: {
            name: period.name,
            durationType: period.durationType,
            startDate: startDate.toISOString(),
            endDate: endDate.toISOString(),
            status,
          },
        },
        tx,
      );

      return period;
    });
  }

  async updateInvestmentPeriod(
    accountId: string,
    periodId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: UpdateInvestmentPeriodDto,
  ) {
    this.ensureActiveShareAccount(context);
    const period = await this.prisma.investmentPeriod.findFirst({
      where: { id: periodId, financialAccountId: accountId },
    });
    if (!period) {
      throw new NotFoundException('Investment period not found.');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.investmentPeriod.update({
        where: { id: period.id },
        data: {
          status: dto.status ?? period.status,
          distributionMethod: dto.distributionMethod ?? period.distributionMethod,
          closedAt:
            dto.status === InvestmentPeriodStatus.CLOSED && !period.closedAt
              ? new Date()
              : period.closedAt,
          settledAt:
            dto.status === InvestmentPeriodStatus.SETTLED && !period.settledAt
              ? new Date()
              : period.settledAt,
        },
      });

      await this.auditService.log(
        {
          actorUserId,
          groupId: context.groupId,
          financialAccountId: accountId,
          action: 'INVESTMENT_PERIOD_UPDATED',
          resourceType: 'InvestmentPeriod',
          resourceId: period.id,
          previousValues: { status: period.status, distributionMethod: period.distributionMethod },
          newValues: { status: updated.status, distributionMethod: updated.distributionMethod },
        },
        tx,
      );

      return updated;
    });
  }

  async listShareTransactions(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
  ) {
    const canSeeAll =
      context.permissions.includes('MANAGE_SHARES') ||
      context.permissions.includes('VIEW_MEMBER_CONTRIBUTIONS');

    return this.prisma.shareTransaction.findMany({
      where: {
        financialAccountId: accountId,
        ...(canSeeAll ? {} : { userId: actorUserId }),
      },
      include: {
        user: { select: { id: true, fullName: true, email: true } },
        targetUser: { select: { id: true, fullName: true, email: true } },
        recordedBy: { select: { id: true, fullName: true } },
        approvedBy: { select: { id: true, fullName: true } },
        transaction: { select: { id: true, transactionNumber: true, status: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async purchaseShares(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: PurchaseSharesDto,
  ) {
    this.ensureActiveShareAccount(context);
    const targetUserId = dto.userId ?? actorUserId;
    const isOfficial = context.permissions.includes('MANAGE_SHARES');

    if (targetUserId !== actorUserId && !isOfficial) {
      throw new ForbiddenException(
        'Recording share purchases for other members requires MANAGE_SHARES permission.',
      );
    }

    const config = await this.prisma.shareConfiguration.findUnique({
      where: { financialAccountId: accountId },
    });
    if (!config) {
      throw new BadRequestException('Configure share price and rules before purchasing shares.');
    }

    if (!isOfficial && !config.allowMemberSelfPurchase) {
      throw new ForbiddenException(
        'Only authorised officials can record share purchases on this account.',
      );
    }

    if (dto.isBackdated && !isOfficial) {
      throw new ForbiddenException('Only authorised officials can record backdated purchases.');
    }
    if (dto.isBackdated && !dto.backdateReason?.trim()) {
      throw new BadRequestException('backdateReason is required for backdated share purchases.');
    }

    const shares = this.parsePositiveDecimal(dto.shares, 'shares');
    const sharePrice = toDecimal(config.shareValue.toString());
    const totalAmount = shares.times(sharePrice).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const txDate = dto.transactionDate ? new Date(dto.transactionDate) : new Date();
    const requiresApproval = !isOfficial && (config.requirePurchaseApproval ?? true);

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        const { idempotencyKey: _ignoredKey, ...payloadForHash } = dto;
        return this.idempotency.executeInTx(tx, {
          financialAccountId: accountId,
          scope: 'SHARES_PURCHASE',
          idempotencyKey: dto.idempotencyKey,
          payload: payloadForHash,
          operation: async () => {
            const existingHolding = await tx.memberShareholding.findUnique({
              where: {
                financialAccountId_userId: { financialAccountId: accountId, userId: targetUserId },
              },
            });
            const currentShares = existingHolding
              ? toDecimal(existingHolding.totalShares.toString())
              : new Decimal(0);
            const nextShares = currentShares.plus(shares);

            if (currentShares.equals(0) && shares.lessThan(config.minShares)) {
              throw new BadRequestException(
                `Minimum initial share purchase is ${config.minShares} shares.`,
              );
            }
            if (config.maxShares !== null && nextShares.greaterThan(config.maxShares)) {
              throw new BadRequestException(
                `Maximum allowed shareholding is ${config.maxShares} shares.`,
              );
            }

            if (requiresApproval) {
              const pendingTx = await tx.shareTransaction.create({
                data: {
                  financialAccountId: accountId,
                  userId: targetUserId,
                  type: currentShares.equals(0)
                    ? ShareTransactionType.PURCHASE
                    : ShareTransactionType.ADDITIONAL_PURCHASE,
                  status: ShareTransactionStatus.PENDING_VERIFICATION,
                  shares: new Prisma.Decimal(shares.toFixed(4)),
                  sharePrice: new Prisma.Decimal(sharePrice.toFixed(4)),
                  totalAmount: new Prisma.Decimal(totalAmount.toFixed(4)),
                  paymentMethod: dto.paymentMethod,
                  paymentReference: dto.paymentReference?.trim() || null,
                  transactionDate: txDate,
                  reason: dto.reason?.trim() || null,
                  notes: dto.notes?.trim() || null,
                  recordedById: actorUserId,
                },
                include: {
                  user: { select: { id: true, fullName: true, email: true } },
                },
              });

              await this.auditService.log(
                {
                  actorUserId,
                  groupId: context.groupId,
                  financialAccountId: accountId,
                  action: 'SHARES_PURCHASE_SUBMITTED',
                  resourceType: 'ShareTransaction',
                  resourceId: pendingTx.id,
                  newValues: {
                    userId: targetUserId,
                    shares: shares.toFixed(2),
                    totalAmount: formatMoneyString(totalAmount),
                    status: ShareTransactionStatus.PENDING_VERIFICATION,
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
                    requiredPermission: 'MANAGE_SHARES',
                    type: 'SHARE_PURCHASE_PENDING',
                    title: 'Share Purchase Pending Verification',
                    message: `A member submitted a purchase of ${shares.toFixed(2)} shares (${context.currency} ${formatMoneyString(totalAmount)}) for verification.`,
                    metadata: { shareTransactionId: pendingTx.id, userId: targetUserId },
                  },
                  tx,
                );
              }

              return pendingTx;
            }

            return this.postConfirmedPurchaseInTx(tx, {
              accountId,
              context,
              actorUserId,
              targetUserId,
              currentShares,
              shares,
              sharePrice,
              totalAmount,
              txDate,
              paymentMethod: dto.paymentMethod,
              paymentReference: dto.paymentReference,
              reason: dto.reason,
              notes: dto.notes,
              isBackdated: Boolean(dto.isBackdated),
              backdateReason: dto.backdateReason,
              idempotencyKey: dto.idempotencyKey,
              existingHolding,
            });
          },
        });
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  private async postConfirmedPurchaseInTx(
    tx: Prisma.TransactionClient,
    params: {
      accountId: string;
      context: ActiveAccountContext;
      actorUserId: string;
      targetUserId: string;
      currentShares: Decimal;
      shares: Decimal;
      sharePrice: Decimal;
      totalAmount: Decimal;
      txDate: Date;
      paymentMethod: PaymentMethod;
      paymentReference?: string;
      reason?: string;
      notes?: string;
      isBackdated: boolean;
      backdateReason?: string;
      idempotencyKey?: string;
      existingHolding: { id: string; initialPurchaseDate?: Date | null } | null;
      existingShareTxId?: string;
    },
  ) {
    const {
      accountId,
      context,
      actorUserId,
      targetUserId,
      currentShares,
      shares,
      sharePrice,
      totalAmount,
      txDate,
      paymentMethod,
      paymentReference,
      reason,
      notes,
      isBackdated,
      backdateReason,
      idempotencyKey,
      existingHolding,
      existingShareTxId,
    } = params;

    const assetCode = this.ledgerService.getAssetCodeForPaymentMethod(paymentMethod);
    const nextShares = currentShares.plus(shares);

    const ledgerTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
      financialAccountId: accountId,
      groupId: context.groupId,
      currency: context.currency,
      actorUserId,
      category: TransactionCategory.SHARE_PURCHASE,
      amount: totalAmount,
      description:
        reason?.trim() ||
        `Purchase of ${shares.toString()} shares @ ${formatMoneyString(sharePrice)}`,
      transactionDate: txDate,
      paymentMethod,
      externalReference: paymentReference,
      idempotencyKey,
      lines: [
        {
          ledgerCode: assetCode,
          debitAmount: totalAmount,
          creditAmount: new Decimal(0),
          memo: `Share purchase receipt (${paymentMethod})`,
        },
        {
          ledgerCode: '3000',
          debitAmount: new Decimal(0),
          creditAmount: totalAmount,
          memo: 'Member share capital issued',
        },
      ],
    });

    const nextValue = nextShares.times(sharePrice).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const shouldSetInitialDate =
      !existingHolding?.initialPurchaseDate ||
      (isBackdated && txDate.getTime() < existingHolding.initialPurchaseDate.getTime());

    await tx.memberShareholding.upsert({
      where: {
        financialAccountId_userId: { financialAccountId: accountId, userId: targetUserId },
      },
      update: {
        totalShares: new Prisma.Decimal(nextShares.toFixed(4)),
        totalValue: new Prisma.Decimal(nextValue.toFixed(4)),
        ...(shouldSetInitialDate ? { initialPurchaseDate: txDate } : {}),
      },
      create: {
        financialAccountId: accountId,
        userId: targetUserId,
        totalShares: new Prisma.Decimal(nextShares.toFixed(4)),
        totalValue: new Prisma.Decimal(nextValue.toFixed(4)),
        initialPurchaseDate: txDate,
      },
    });

    const shareTx = existingShareTxId
      ? await tx.shareTransaction.update({
          where: { id: existingShareTxId },
          data: {
            transactionId: ledgerTx.id,
            status: ShareTransactionStatus.COMPLETED,
            approvedById: actorUserId,
            approvedAt: new Date(),
            completedAt: new Date(),
          },
          include: {
            user: { select: { id: true, fullName: true, email: true } },
            transaction: { select: { id: true, transactionNumber: true, status: true } },
          },
        })
      : await tx.shareTransaction.create({
          data: {
            financialAccountId: accountId,
            userId: targetUserId,
            transactionId: ledgerTx.id,
            type: currentShares.equals(0)
              ? ShareTransactionType.PURCHASE
              : ShareTransactionType.ADDITIONAL_PURCHASE,
            status: ShareTransactionStatus.COMPLETED,
            shares: new Prisma.Decimal(shares.toFixed(4)),
            sharePrice: new Prisma.Decimal(sharePrice.toFixed(4)),
            totalAmount: new Prisma.Decimal(totalAmount.toFixed(4)),
            paymentMethod,
            paymentReference: paymentReference?.trim() || null,
            transactionDate: txDate,
            reason: reason?.trim() || null,
            notes: notes?.trim() || null,
            recordedById: actorUserId,
            approvedById: actorUserId,
            approvedAt: new Date(),
            completedAt: new Date(),
            isBackdated,
            backdateReason: backdateReason?.trim() || null,
            backdateAuthorizedById: isBackdated ? actorUserId : null,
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
        action: 'SHARES_PURCHASED',
        resourceType: 'ShareTransaction',
        resourceId: shareTx.id,
        newValues: {
          userId: targetUserId,
          shares: shares.toFixed(2),
          totalAmount: formatMoneyString(totalAmount),
          isBackdated,
        },
      },
      tx,
    );

    return shareTx;
  }

  async reviewShareTransaction(
    accountId: string,
    shareTxId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: ReviewShareTransactionDto,
  ) {
    this.ensureActiveShareAccount(context);
    const accountConfig = await this.prisma.accountConfiguration.findUnique({
      where: { financialAccountId: accountId },
    });

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        const shareTx = await tx.shareTransaction.findFirst({
          where: { id: shareTxId, financialAccountId: accountId },
        });
        if (!shareTx) {
          throw new NotFoundException('Share transaction not found.');
        }
        if (shareTx.status !== ShareTransactionStatus.PENDING_VERIFICATION) {
          throw new ConflictException(
            `Share transaction has already been reviewed (status: ${shareTx.status}).`,
          );
        }
        if (shareTx.recordedById === actorUserId && !accountConfig?.allowSelfApproval) {
          throw new ForbiddenException(
            'Self-approval is disabled: submitter cannot approve their own share transaction.',
          );
        }

        if (dto.decision === 'REJECTED') {
          const rejected = await tx.shareTransaction.update({
            where: { id: shareTx.id },
            data: {
              status: ShareTransactionStatus.REJECTED,
              approvedById: actorUserId,
              approvedAt: new Date(),
              rejectionReason: dto.reason?.trim() || null,
            },
          });

          await this.auditService.log(
            {
              actorUserId,
              groupId: context.groupId,
              financialAccountId: accountId,
              action: 'SHARE_TRANSACTION_REJECTED',
              resourceType: 'ShareTransaction',
              resourceId: shareTx.id,
              newValues: { reason: dto.reason?.trim() || null },
            },
            tx,
          );

          return rejected;
        }

        const shares = toDecimal(shareTx.shares.toString());
        const sharePrice = toDecimal(shareTx.sharePrice.toString());
        const totalAmount = toDecimal(shareTx.totalAmount.toString());

        if (
          shareTx.type === ShareTransactionType.PURCHASE ||
          shareTx.type === ShareTransactionType.ADDITIONAL_PURCHASE
        ) {
          const holding = await tx.memberShareholding.findUnique({
            where: {
              financialAccountId_userId: { financialAccountId: accountId, userId: shareTx.userId },
            },
          });
          const currentShares = holding
            ? toDecimal(holding.totalShares.toString())
            : new Decimal(0);

          return this.postConfirmedPurchaseInTx(tx, {
            accountId,
            context,
            actorUserId,
            targetUserId: shareTx.userId,
            currentShares,
            shares,
            sharePrice,
            totalAmount,
            txDate: shareTx.transactionDate ?? shareTx.createdAt,
            paymentMethod: shareTx.paymentMethod ?? PaymentMethod.MPESA,
            paymentReference: shareTx.paymentReference ?? undefined,
            reason: shareTx.reason ?? undefined,
            notes: shareTx.notes ?? undefined,
            isBackdated: shareTx.isBackdated,
            backdateReason: shareTx.backdateReason ?? undefined,
            idempotencyKey: dto.idempotencyKey,
            existingHolding: holding,
            existingShareTxId: shareTx.id,
          });
        }

        if (shareTx.type === ShareTransactionType.REDEMPTION) {
          // Approval does NOT mark payment completed or reduce shares until payment is recorded
          const approved = await tx.shareTransaction.update({
            where: { id: shareTx.id },
            data: {
              status: ShareTransactionStatus.APPROVED,
              approvedById: actorUserId,
              approvedAt: new Date(),
            },
          });

          await this.auditService.log(
            {
              actorUserId,
              groupId: context.groupId,
              financialAccountId: accountId,
              action: 'SHARE_REDEMPTION_APPROVED',
              resourceType: 'ShareTransaction',
              resourceId: shareTx.id,
              newValues: { shares: shares.toFixed(2), totalAmount: formatMoneyString(totalAmount) },
            },
            tx,
          );

          return approved;
        }

        if (shareTx.type === ShareTransactionType.TRANSFER_OUT && shareTx.targetUserId) {
          const [fromHolding, toHolding] = await Promise.all([
            tx.memberShareholding.findUnique({
              where: {
                financialAccountId_userId: { financialAccountId: accountId, userId: shareTx.userId },
              },
            }),
            tx.memberShareholding.findUnique({
              where: {
                financialAccountId_userId: {
                  financialAccountId: accountId,
                  userId: shareTx.targetUserId,
                },
              },
            }),
          ]);
          const fromShares = fromHolding
            ? toDecimal(fromHolding.totalShares.toString())
            : new Decimal(0);
          if (fromShares.lessThan(shares)) {
            throw new BadRequestException('Insufficient shares available to complete transfer.');
          }
          const toShares = toHolding ? toDecimal(toHolding.totalShares.toString()) : new Decimal(0);
          const nextFrom = fromShares.minus(shares);
          const nextTo = toShares.plus(shares);

          await tx.memberShareholding.update({
            where: { id: fromHolding!.id },
            data: {
              totalShares: new Prisma.Decimal(nextFrom.toFixed(4)),
              totalValue: new Prisma.Decimal(
                nextFrom.times(sharePrice).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(4),
              ),
            },
          });
          await tx.memberShareholding.upsert({
            where: {
              financialAccountId_userId: {
                financialAccountId: accountId,
                userId: shareTx.targetUserId,
              },
            },
            update: {
              totalShares: new Prisma.Decimal(nextTo.toFixed(4)),
              totalValue: new Prisma.Decimal(
                nextTo.times(sharePrice).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(4),
              ),
            },
            create: {
              financialAccountId: accountId,
              userId: shareTx.targetUserId,
              totalShares: new Prisma.Decimal(nextTo.toFixed(4)),
              totalValue: new Prisma.Decimal(
                nextTo.times(sharePrice).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(4),
              ),
              initialPurchaseDate: new Date(),
            },
          });

          const completedOut = await tx.shareTransaction.update({
            where: { id: shareTx.id },
            data: {
              status: ShareTransactionStatus.COMPLETED,
              approvedById: actorUserId,
              approvedAt: new Date(),
              completedAt: new Date(),
            },
          });

          await tx.shareTransaction.create({
            data: {
              financialAccountId: accountId,
              userId: shareTx.targetUserId,
              targetUserId: shareTx.userId,
              type: ShareTransactionType.TRANSFER_IN,
              status: ShareTransactionStatus.COMPLETED,
              shares: shareTx.shares,
              sharePrice: shareTx.sharePrice,
              totalAmount: shareTx.totalAmount,
              reason: shareTx.reason,
              recordedById: shareTx.recordedById,
              approvedById: actorUserId,
              approvedAt: new Date(),
              completedAt: new Date(),
            },
          });

          return completedOut;
        }

        throw new BadRequestException(`Unsupported share transaction review type: ${shareTx.type}`);
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async redeemShares(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: RedeemSharesDto,
  ) {
    this.ensureActiveShareAccount(context);
    const targetUserId = dto.userId ?? actorUserId;
    const isOfficial = context.permissions.includes('MANAGE_SHARES');
    if (targetUserId !== actorUserId && !isOfficial) {
      throw new ForbiddenException('Redeeming shares for another member requires MANAGE_SHARES.');
    }

    const config = await this.prisma.shareConfiguration.findUnique({
      where: { financialAccountId: accountId },
    });
    if (!config) {
      throw new BadRequestException('Share configuration not found.');
    }
    if (!config.allowRedemption) {
      throw new BadRequestException('Share redemption is disabled in account configuration.');
    }

    const shares = this.parsePositiveDecimal(dto.shares, 'shares');
    const sharePrice = toDecimal(config.shareValue.toString());
    const totalAmount = shares.times(sharePrice).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const assetCode = this.ledgerService.getAssetCodeForPaymentMethod(dto.paymentMethod);

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        const { idempotencyKey: _ignoredKey, ...payloadForHash } = dto;
        return this.idempotency.executeInTx(tx, {
          financialAccountId: accountId,
          scope: 'SHARES_REDEEM',
          idempotencyKey: dto.idempotencyKey,
          payload: payloadForHash,
          operation: async () => {
            const holding = await tx.memberShareholding.findUnique({
              where: {
                financialAccountId_userId: { financialAccountId: accountId, userId: targetUserId },
              },
            });
            const currentShares = holding
              ? toDecimal(holding.totalShares.toString())
              : new Decimal(0);
            if (currentShares.lessThan(shares)) {
              throw new BadRequestException('Insufficient shares available for redemption.');
            }

            const remainingShares = currentShares.minus(shares);
            if (remainingShares.greaterThan(0) && config.allowPartialRedemption === false) {
              throw new BadRequestException('Partial share redemption is disabled.');
            }
            if (
              remainingShares.greaterThan(0) &&
              config.minShares != null &&
              remainingShares.lessThan(config.minShares)
            ) {
              throw new BadRequestException(
                `Remaining shareholding (${remainingShares.toFixed(2)}) cannot be below minimum shares (${config.minShares}) unless redeeming in full.`,
              );
            }
            if (config.minHoldingPeriodDays > 0 && holding?.initialPurchaseDate) {
              const daysHeld =
                (Date.now() - holding.initialPurchaseDate.getTime()) / (1000 * 60 * 60 * 24);
              if (daysHeld < config.minHoldingPeriodDays) {
                throw new BadRequestException(
                  `Minimum holding period of ${config.minHoldingPeriodDays} days has not been met.`,
                );
              }
            }

            if (dto.requestOnly || !isOfficial) {
              const reqTx = await tx.shareTransaction.create({
                data: {
                  financialAccountId: accountId,
                  userId: targetUserId,
                  type: ShareTransactionType.REDEMPTION,
                  status: ShareTransactionStatus.PENDING_VERIFICATION,
                  shares: new Prisma.Decimal(shares.toFixed(4)),
                  sharePrice: new Prisma.Decimal(sharePrice.toFixed(4)),
                  totalAmount: new Prisma.Decimal(totalAmount.toFixed(4)),
                  paymentMethod: dto.paymentMethod,
                  paymentReference: dto.paymentReference?.trim() || null,
                  reason: dto.reason.trim(),
                  recordedById: actorUserId,
                },
                include: {
                  user: { select: { id: true, fullName: true, email: true } },
                },
              });

              await this.auditService.log(
                {
                  actorUserId,
                  groupId: context.groupId,
                  financialAccountId: accountId,
                  action: 'SHARE_REDEMPTION_REQUESTED',
                  resourceType: 'ShareTransaction',
                  resourceId: reqTx.id,
                  newValues: {
                    userId: targetUserId,
                    shares: shares.toFixed(2),
                    totalAmount: formatMoneyString(totalAmount),
                  },
                },
                tx,
              );

              return reqTx;
            }

            const ledgerTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
              financialAccountId: accountId,
              groupId: context.groupId,
              currency: context.currency,
              actorUserId,
              category: TransactionCategory.SHARE_REDEMPTION,
              amount: totalAmount,
              description: `Share redemption (${shares.toString()} shares): ${dto.reason.trim()}`,
              transactionDate: new Date(),
              paymentMethod: dto.paymentMethod,
              externalReference: dto.paymentReference,
              idempotencyKey: dto.idempotencyKey,
              lines: [
                {
                  ledgerCode: '3000',
                  debitAmount: totalAmount,
                  creditAmount: new Decimal(0),
                  memo: 'Member share capital redeemed',
                },
                {
                  ledgerCode: assetCode,
                  debitAmount: new Decimal(0),
                  creditAmount: totalAmount,
                  memo: `Share redemption payout (${dto.paymentMethod})`,
                },
              ],
            });

            const nextValue = remainingShares
              .times(sharePrice)
              .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
            await tx.memberShareholding.update({
              where: { id: holding!.id },
              data: {
                totalShares: new Prisma.Decimal(remainingShares.toFixed(4)),
                totalValue: new Prisma.Decimal(nextValue.toFixed(4)),
              },
            });

            const shareTx = await tx.shareTransaction.create({
              data: {
                financialAccountId: accountId,
                userId: targetUserId,
                transactionId: ledgerTx.id,
                type: ShareTransactionType.REDEMPTION,
                status: ShareTransactionStatus.COMPLETED,
                shares: new Prisma.Decimal(shares.toFixed(4)),
                sharePrice: new Prisma.Decimal(sharePrice.toFixed(4)),
                totalAmount: new Prisma.Decimal(totalAmount.toFixed(4)),
                paymentMethod: dto.paymentMethod,
                paymentReference: dto.paymentReference?.trim() || null,
                transactionDate: new Date(),
                reason: dto.reason.trim(),
                recordedById: actorUserId,
                approvedById: actorUserId,
                approvedAt: new Date(),
                completedAt: new Date(),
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
                action: 'SHARES_REDEEMED',
                resourceType: 'ShareTransaction',
                resourceId: shareTx.id,
                newValues: {
                  userId: targetUserId,
                  shares: shares.toFixed(2),
                  totalAmount: formatMoneyString(totalAmount),
                },
              },
              tx,
            );

            return shareTx;
          },
        });
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async completeRedemption(
    accountId: string,
    shareTxId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: CompleteRedemptionDto,
  ) {
    this.ensureActiveShareAccount(context);
    const assetCode = this.ledgerService.getAssetCodeForPaymentMethod(dto.paymentMethod);
    const paymentDate = dto.paymentDate ? new Date(dto.paymentDate) : new Date();

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        const shareTx = await tx.shareTransaction.findFirst({
          where: {
            id: shareTxId,
            financialAccountId: accountId,
            type: ShareTransactionType.REDEMPTION,
          },
        });
        if (!shareTx) {
          throw new NotFoundException('Redemption request not found.');
        }
        if (shareTx.status === ShareTransactionStatus.COMPLETED) {
          throw new ConflictException('Redemption payout has already been completed.');
        }
        if (shareTx.status !== ShareTransactionStatus.APPROVED) {
          throw new BadRequestException(
            `Redemption must be APPROVED before payout (current status: ${shareTx.status}).`,
          );
        }

        const holding = await tx.memberShareholding.findUnique({
          where: {
            financialAccountId_userId: { financialAccountId: accountId, userId: shareTx.userId },
          },
        });
        const currentShares = holding
          ? toDecimal(holding.totalShares.toString())
          : new Decimal(0);
        const shares = toDecimal(shareTx.shares.toString());
        if (currentShares.lessThan(shares)) {
          throw new BadRequestException('Insufficient shares remaining to complete redemption.');
        }

        const totalAmount = toDecimal(shareTx.totalAmount.toString());
        const sharePrice = toDecimal(shareTx.sharePrice.toString());

        const ledgerTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
          financialAccountId: accountId,
          groupId: context.groupId,
          currency: context.currency,
          actorUserId,
          category: TransactionCategory.SHARE_REDEMPTION,
          amount: totalAmount,
          description: `Approved share redemption payout (${shares.toString()} shares)`,
          transactionDate: paymentDate,
          paymentMethod: dto.paymentMethod,
          externalReference: dto.paymentReference,
          idempotencyKey: dto.idempotencyKey,
          lines: [
            {
              ledgerCode: '3000',
              debitAmount: totalAmount,
              creditAmount: new Decimal(0),
              memo: 'Member share capital redeemed',
            },
            {
              ledgerCode: assetCode,
              debitAmount: new Decimal(0),
              creditAmount: totalAmount,
              memo: `Share redemption payout (${dto.paymentMethod})`,
            },
          ],
        });

        const nextShares = currentShares.minus(shares);
        const nextValue = nextShares.times(sharePrice).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
        await tx.memberShareholding.update({
          where: { id: holding!.id },
          data: {
            totalShares: new Prisma.Decimal(nextShares.toFixed(4)),
            totalValue: new Prisma.Decimal(nextValue.toFixed(4)),
          },
        });

        const completed = await tx.shareTransaction.update({
          where: { id: shareTx.id },
          data: {
            transactionId: ledgerTx.id,
            status: ShareTransactionStatus.COMPLETED,
            paymentMethod: dto.paymentMethod,
            paymentReference: dto.paymentReference?.trim() || shareTx.paymentReference,
            transactionDate: paymentDate,
            completedAt: new Date(),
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
            action: 'SHARE_REDEMPTION_PAID',
            resourceType: 'ShareTransaction',
            resourceId: shareTx.id,
            newValues: {
              transactionId: ledgerTx.id,
              totalAmount: formatMoneyString(totalAmount),
            },
          },
          tx,
        );

        return completed;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async transferShares(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: TransferSharesDto,
  ) {
    this.ensureActiveShareAccount(context);
    const fromUserId = dto.fromUserId ?? actorUserId;
    const toUserId = dto.toUserId;
    const isOfficial = context.permissions.includes('MANAGE_SHARES');
    if (fromUserId !== actorUserId && !isOfficial) {
      throw new ForbiddenException('Transferring another member shares requires MANAGE_SHARES.');
    }
    if (fromUserId === toUserId) {
      throw new BadRequestException('Source and recipient members must be different.');
    }

    const config = await this.prisma.shareConfiguration.findUnique({
      where: { financialAccountId: accountId },
    });
    if (!config) {
      throw new BadRequestException('Share configuration not found.');
    }
    if (!config.allowTransfer) {
      throw new BadRequestException('Share transfer is disabled in account configuration.');
    }

    const shares = this.parsePositiveDecimal(dto.shares, 'shares');
    const sharePrice = toDecimal(config.shareValue.toString());
    const totalAmount = shares.times(sharePrice).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        const [fromHolding, toHolding] = await Promise.all([
          tx.memberShareholding.findUnique({
            where: { financialAccountId_userId: { financialAccountId: accountId, userId: fromUserId } },
          }),
          tx.memberShareholding.findUnique({
            where: { financialAccountId_userId: { financialAccountId: accountId, userId: toUserId } },
          }),
        ]);

        const fromShares = fromHolding ? toDecimal(fromHolding.totalShares.toString()) : new Decimal(0);
        if (fromShares.lessThan(shares)) {
          throw new BadRequestException('Insufficient shares available to transfer.');
        }

        const toShares = toHolding ? toDecimal(toHolding.totalShares.toString()) : new Decimal(0);
        const nextToShares = toShares.plus(shares);
        if (config.maxShares !== null && nextToShares.greaterThan(config.maxShares)) {
          throw new BadRequestException(
            `Transfer exceeds recipient maximum shareholding of ${config.maxShares} shares.`,
          );
        }

        if (dto.requestOnly || !isOfficial) {
          const reqTx = await tx.shareTransaction.create({
            data: {
              financialAccountId: accountId,
              userId: fromUserId,
              targetUserId: toUserId,
              type: ShareTransactionType.TRANSFER_OUT,
              status: ShareTransactionStatus.PENDING_VERIFICATION,
              shares: new Prisma.Decimal(shares.toFixed(4)),
              sharePrice: new Prisma.Decimal(sharePrice.toFixed(4)),
              totalAmount: new Prisma.Decimal(totalAmount.toFixed(4)),
              reason: dto.reason.trim(),
              recordedById: actorUserId,
            },
          });

          await this.auditService.log(
            {
              actorUserId,
              groupId: context.groupId,
              financialAccountId: accountId,
              action: 'SHARE_TRANSFER_REQUESTED',
              resourceType: 'ShareTransaction',
              resourceId: reqTx.id,
              newValues: { fromUserId, toUserId, shares: shares.toFixed(2) },
            },
            tx,
          );

          return { transferRequest: reqTx };
        }

        const nextFromShares = fromShares.minus(shares);
        await tx.memberShareholding.update({
          where: { id: fromHolding!.id },
          data: {
            totalShares: new Prisma.Decimal(nextFromShares.toFixed(4)),
            totalValue: new Prisma.Decimal(
              nextFromShares.times(sharePrice).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(4),
            ),
          },
        });

        await tx.memberShareholding.upsert({
          where: { financialAccountId_userId: { financialAccountId: accountId, userId: toUserId } },
          update: {
            totalShares: new Prisma.Decimal(nextToShares.toFixed(4)),
            totalValue: new Prisma.Decimal(
              nextToShares.times(sharePrice).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(4),
            ),
          },
          create: {
            financialAccountId: accountId,
            userId: toUserId,
            totalShares: new Prisma.Decimal(nextToShares.toFixed(4)),
            totalValue: new Prisma.Decimal(
              nextToShares.times(sharePrice).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(4),
            ),
            initialPurchaseDate: new Date(),
          },
        });

        const [outTx, inTx] = await Promise.all([
          tx.shareTransaction.create({
            data: {
              financialAccountId: accountId,
              userId: fromUserId,
              targetUserId: toUserId,
              type: ShareTransactionType.TRANSFER_OUT,
              status: ShareTransactionStatus.COMPLETED,
              shares: new Prisma.Decimal(shares.toFixed(4)),
              sharePrice: new Prisma.Decimal(sharePrice.toFixed(4)),
              totalAmount: new Prisma.Decimal(totalAmount.toFixed(4)),
              transactionDate: new Date(),
              reason: dto.reason.trim(),
              recordedById: actorUserId,
              approvedById: actorUserId,
              approvedAt: new Date(),
              completedAt: new Date(),
            },
          }),
          tx.shareTransaction.create({
            data: {
              financialAccountId: accountId,
              userId: toUserId,
              targetUserId: fromUserId,
              type: ShareTransactionType.TRANSFER_IN,
              status: ShareTransactionStatus.COMPLETED,
              shares: new Prisma.Decimal(shares.toFixed(4)),
              sharePrice: new Prisma.Decimal(sharePrice.toFixed(4)),
              totalAmount: new Prisma.Decimal(totalAmount.toFixed(4)),
              transactionDate: new Date(),
              reason: dto.reason.trim(),
              recordedById: actorUserId,
              approvedById: actorUserId,
              approvedAt: new Date(),
              completedAt: new Date(),
            },
          }),
        ]);

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'SHARES_TRANSFERRED',
            resourceType: 'ShareTransaction',
            resourceId: outTx.id,
            newValues: {
              fromUserId,
              toUserId,
              shares: shares.toFixed(2),
              totalAmount: formatMoneyString(totalAmount),
            },
          },
          tx,
        );

        return { transferOut: outTx, transferIn: inTx };
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async updateMemberShareStatus(
    accountId: string,
    targetUserId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: UpdateMemberShareStatusDto,
  ) {
    this.ensureActiveShareAccount(context);
    const holding = await this.prisma.memberShareholding.findUnique({
      where: {
        financialAccountId_userId: { financialAccountId: accountId, userId: targetUserId },
      },
    });
    if (!holding) {
      throw new NotFoundException('Member shareholding not found.');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.memberShareholding.update({
        where: { id: holding.id },
        data: {
          membershipStatus: dto.membershipStatus,
          statusNotes: dto.statusNotes?.trim() || null,
        },
      });

      await this.auditService.log(
        {
          actorUserId,
          groupId: context.groupId,
          financialAccountId: accountId,
          action: 'SHARE_MEMBER_STATUS_UPDATED',
          resourceType: 'MemberShareholding',
          resourceId: holding.id,
          previousValues: { membershipStatus: holding.membershipStatus },
          newValues: {
            membershipStatus: dto.membershipStatus,
            statusNotes: dto.statusNotes?.trim() || null,
          },
        },
        tx,
      );

      return updated;
    });
  }

  async recordInvestmentIncomeOrExpense(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: RecordInvestmentIncomeDto,
  ) {
    this.ensureActiveShareAccount(context);
    const amount = this.parsePositiveDecimal(dto.amount, 'amount');
    const txDate = dto.transactionDate ? new Date(dto.transactionDate) : new Date();
    const assetCode = this.ledgerService.getAssetCodeForPaymentMethod(dto.paymentMethod);

    const lines =
      dto.kind === 'INCOME'
        ? [
            {
              ledgerCode: assetCode,
              debitAmount: amount,
              creditAmount: new Decimal(0),
              memo: `Investment income receipt (${dto.paymentMethod})`,
            },
            {
              ledgerCode: '4000',
              debitAmount: new Decimal(0),
              creditAmount: amount,
              memo: dto.description.trim(),
            },
          ]
        : [
            {
              ledgerCode: '5000',
              debitAmount: amount,
              creditAmount: new Decimal(0),
              memo: dto.description.trim(),
            },
            {
              ledgerCode: assetCode,
              debitAmount: new Decimal(0),
              creditAmount: amount,
              memo: `Investment expense payout (${dto.paymentMethod})`,
            },
          ];

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        const ledgerTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
          financialAccountId: accountId,
          groupId: context.groupId,
          currency: context.currency,
          actorUserId,
          category:
            dto.kind === 'INCOME' ? TransactionCategory.INTEREST_INCOME : TransactionCategory.EXPENSE,
          amount,
          description: dto.description.trim(),
          transactionDate: txDate,
          paymentMethod: dto.paymentMethod,
          externalReference: dto.paymentReference,
          idempotencyKey: dto.idempotencyKey,
          lines,
        });

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action:
              dto.kind === 'INCOME'
                ? 'INVESTMENT_INCOME_RECORDED'
                : 'INVESTMENT_EXPENSE_RECORDED',
            resourceType: 'FinancialTransaction',
            resourceId: ledgerTx.id,
            newValues: {
              kind: dto.kind,
              amount: formatMoneyString(amount),
              description: dto.description.trim(),
            },
          },
          tx,
        );

        return ledgerTx;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async listDistributions(accountId: string) {
    return this.prisma.distribution.findMany({
      where: { financialAccountId: accountId },
      include: {
        createdBy: { select: { id: true, fullName: true } },
        approvedBy: { select: { id: true, fullName: true } },
        investmentPeriod: { select: { id: true, name: true, startDate: true, endDate: true } },
        allocations: {
          include: {
            user: { select: { id: true, fullName: true, email: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createDistribution(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: CreateDistributionDto,
  ) {
    this.ensureActiveShareAccount(context);

    const [config, holdings, ledgerSummary] = await Promise.all([
      this.prisma.shareConfiguration.findUnique({ where: { financialAccountId: accountId } }),
      this.prisma.memberShareholding.findMany({
        where: { financialAccountId: accountId },
        orderBy: { totalShares: 'desc' },
      }),
      this.ledgerService.getAccountLedgerSummary(accountId),
    ]);

    const period = dto.investmentPeriodId
      ? await this.prisma.investmentPeriod.findFirst({
          where: { id: dto.investmentPeriodId, financialAccountId: accountId },
        })
      : null;
    if (dto.investmentPeriodId && !period) {
      throw new NotFoundException('Investment period not found.');
    }

    // Derive authoritative financial figures from ledger when not explicitly overridden
    const accounts = ledgerSummary.accounts ?? [];
    const getCodeBal = (code: string) =>
      toDecimal(accounts.find((a) => a.code === code)?.balance ?? '0');

    const interestIncomeReceived = getCodeBal('4100');
    const penaltiesCollected = getCodeBal('4200');
    const otherIncome = getCodeBal('4000');
    const ledgerTotalIncome = interestIncomeReceived.plus(penaltiesCollected).plus(otherIncome);
    const ledgerTotalExpenses = getCodeBal('5000');

    const totalIncome =
      dto.totalIncome !== undefined ? toDecimal(dto.totalIncome.trim()) : ledgerTotalIncome;
    const totalExpenses =
      dto.totalExpenses !== undefined ? toDecimal(dto.totalExpenses.trim()) : ledgerTotalExpenses;
    const requiredReserves =
      dto.requiredReserves !== undefined
        ? toDecimal(dto.requiredReserves.trim())
        : new Decimal(0);
    const otherLiabilities =
      dto.otherLiabilities !== undefined
        ? toDecimal(dto.otherLiabilities.trim())
        : new Decimal(0);

    const surplus = totalIncome.minus(totalExpenses).minus(requiredReserves).minus(otherLiabilities);
    const distributedAmount =
      dto.distributedAmount !== undefined
        ? this.parsePositiveDecimal(dto.distributedAmount, 'distributedAmount')
        : surplus;

    if (surplus.lessThanOrEqualTo(0) || distributedAmount.greaterThan(surplus)) {
      throw new BadRequestException(
        `distributedAmount (${formatMoneyString(distributedAmount)}) cannot exceed distributable surplus (${formatMoneyString(surplus)}).`,
      );
    }

    const method =
      dto.allocationMethod ??
      period?.distributionMethod ??
      config?.distributionMethod ??
      DistributionMethod.TIME_WEIGHTED_SHARES;

    const eligible = holdings.filter((h) =>
      toDecimal(h.totalShares.toString()).greaterThan(0),
    );
    if (eligible.length === 0) {
      throw new BadRequestException('No eligible shareholders with positive shares.');
    }

    // Compute weights per selected DistributionMethod
    let weightsByUser = new Map<string, Decimal>();
    let shareMonthsByUser = new Map<string, Decimal>();

    if (method === DistributionMethod.TIME_WEIGHTED_SHARES || method === DistributionMethod.AVERAGE_SHARES) {
      const periodStart = period?.startDate ?? new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
      const periodEnd = period?.endDate ?? new Date();
      const confirmedShareTxs = this.prisma.shareTransaction
        ? await this.prisma.shareTransaction.findMany({
            where: {
              financialAccountId: accountId,
              status: ShareTransactionStatus.COMPLETED,
            },
            orderBy: { createdAt: 'asc' },
          })
        : [];

      if (confirmedShareTxs.length > 0) {
        shareMonthsByUser = calculateTimeWeightedShareMonths({
          events: confirmedShareTxs.map((st) => ({
            userId: st.userId,
            type: st.type,
            shares: toDecimal(st.shares.toString()),
            effectiveDate: st.transactionDate ?? st.createdAt,
          })),
          periodStart,
          periodEnd,
        });
      }

      if (shareMonthsByUser.size > 0) {
        weightsByUser = shareMonthsByUser;
      } else {
        for (const h of eligible) {
          weightsByUser.set(h.userId, toDecimal(h.totalShares.toString()));
        }
      }
    } else if (method === DistributionMethod.EQUAL) {
      for (const h of eligible) {
        weightsByUser.set(h.userId, new Decimal(1));
      }
    } else {
      for (const h of eligible) {
        weightsByUser.set(h.userId, toDecimal(h.totalShares.toString()));
      }
    }

    // Fetch outstanding loans funded by this pool to compute end-of-period offsets
    const fundedLoans = this.prisma.loan
      ? await this.prisma.loan.findMany({
          where: {
            fundingAccountId: accountId,
            status: { in: [LoanStatus.ACTIVE, LoanStatus.OVERDUE, LoanStatus.DEFAULTED] },
          },
          orderBy: { createdAt: 'asc' },
        })
      : [];

    const totalWeight = Array.from(weightsByUser.values()).reduce(
      (acc, w) => acc.plus(w),
      new Decimal(0),
    );
    if (totalWeight.lessThanOrEqualTo(0)) {
      throw new BadRequestException('Total eligible shareholding weight is zero.');
    }

    const offsetPrincipalEnabled = config?.offsetPrincipal ?? true;
    const offsetInterestEnabled = config?.offsetInterest ?? true;
    const offsetPenaltiesEnabled = config?.offsetPenalties ?? true;

    const rawAllocations = eligible.map((h) => {
      const shares = toDecimal(h.totalShares.toString());
      const weight = weightsByUser.get(h.userId) ?? new Decimal(0);
      const shareMonths = shareMonthsByUser.get(h.userId) ?? shares;

      let gross = new Decimal(0);
      if (method === DistributionMethod.CUSTOM && dto.customAllocations) {
        const custom = dto.customAllocations.find((c) => c.userId === h.userId);
        gross = custom ? toDecimal(custom.amount) : new Decimal(0);
      } else {
        gross = distributedAmount
          .times(weight)
          .div(totalWeight)
          .toDecimalPlaces(2, Decimal.ROUND_DOWN);
      }

      return {
        userId: h.userId,
        eligibleShares: shares,
        shareMonths,
        grossEntitlement: gross,
        amount: gross,
      };
    });

    if (method !== DistributionMethod.CUSTOM) {
      const allocatedSum = rawAllocations.reduce(
        (acc, a) => acc.plus(a.grossEntitlement),
        new Decimal(0),
      );
      const remainder = distributedAmount.minus(allocatedSum);
      if (remainder.greaterThan(0) && rawAllocations.length > 0) {
        rawAllocations[0].grossEntitlement = rawAllocations[0].grossEntitlement.plus(remainder);
        rawAllocations[0].amount = rawAllocations[0].grossEntitlement;
      }
    }

    // Compute loan offsets per member (never exceeding grossEntitlement)
    let totalLoanOffsets = new Decimal(0);
    let netPayableAmount = new Decimal(0);

    const allocationsWithOffsets = rawAllocations.map((a) => {
      const memberLoan = fundedLoans.find((l) => l.borrowerUserId === a.userId);
      let loanOffsetPrincipal = new Decimal(0);
      let loanOffsetInterest = new Decimal(0);
      let loanOffsetPenalties = new Decimal(0);

      if (memberLoan) {
        let remEntitlement = a.grossEntitlement;
        if (offsetPenaltiesEnabled) {
          const outPen = toDecimal((memberLoan.outstandingPenalties ?? 0).toString());
          loanOffsetPenalties = Decimal.min(remEntitlement, outPen);
          remEntitlement = remEntitlement.minus(loanOffsetPenalties);
        }
        if (offsetInterestEnabled) {
          const outInt = toDecimal(memberLoan.outstandingInterest.toString());
          loanOffsetInterest = Decimal.min(remEntitlement, outInt);
          remEntitlement = remEntitlement.minus(loanOffsetInterest);
        }
        if (offsetPrincipalEnabled) {
          const outPrin = toDecimal(memberLoan.outstandingPrincipal.toString());
          loanOffsetPrincipal = Decimal.min(remEntitlement, outPrin);
          remEntitlement = remEntitlement.minus(loanOffsetPrincipal);
        }
      }

      const totalOffset = loanOffsetPrincipal.plus(loanOffsetInterest).plus(loanOffsetPenalties);
      const netPayable = Decimal.max(0, a.grossEntitlement.minus(totalOffset));
      totalLoanOffsets = totalLoanOffsets.plus(totalOffset);
      netPayableAmount = netPayableAmount.plus(netPayable);

      return {
        ...a,
        loanId: memberLoan?.id ?? null,
        loanOffsetPrincipal,
        loanOffsetInterest,
        loanOffsetPenalties,
        totalLoanOffset: totalOffset,
        netPayable,
        paymentStatus:
          netPayable.equals(0) && totalOffset.greaterThan(0)
            ? SettlementPaymentStatus.OFFSET_FULL
            : SettlementPaymentStatus.PENDING,
      };
    });

    const outstandingLoanPrincipal = fundedLoans.reduce(
      (acc, l) => acc.plus(toDecimal(l.outstandingPrincipal.toString())),
      new Decimal(0),
    );

    return this.prisma.$transaction(
      async (tx) => {
        const dist = await tx.distribution.create({
          data: {
            financialAccountId: accountId,
            investmentPeriodId: dto.investmentPeriodId ?? null,
            totalIncome: new Prisma.Decimal(totalIncome.toFixed(4)),
            totalExpenses: new Prisma.Decimal(totalExpenses.toFixed(4)),
            interestIncomeReceived: new Prisma.Decimal(interestIncomeReceived.toFixed(4)),
            penaltiesCollected: new Prisma.Decimal(penaltiesCollected.toFixed(4)),
            otherIncome: new Prisma.Decimal(otherIncome.toFixed(4)),
            outstandingLoanPrincipal: new Prisma.Decimal(outstandingLoanPrincipal.toFixed(4)),
            requiredReserves: new Prisma.Decimal(requiredReserves.toFixed(4)),
            otherLiabilities: new Prisma.Decimal(otherLiabilities.toFixed(4)),
            distributableSurplus: new Prisma.Decimal(surplus.toFixed(4)),
            distributedAmount: new Prisma.Decimal(distributedAmount.toFixed(4)),
            totalLoanOffsets: new Prisma.Decimal(totalLoanOffsets.toFixed(4)),
            netPayableAmount: new Prisma.Decimal(netPayableAmount.toFixed(4)),
            allocationMethod: method,
            status: DistributionStatus.PENDING_APPROVAL,
            createdById: actorUserId,
            allocations: {
              create: allocationsWithOffsets.map((a) => ({
                userId: a.userId,
                eligibleShares: new Prisma.Decimal(a.eligibleShares.toFixed(4)),
                shareMonths: new Prisma.Decimal(a.shareMonths.toFixed(4)),
                grossEntitlement: new Prisma.Decimal(a.grossEntitlement.toFixed(4)),
                amount: new Prisma.Decimal(a.amount.toFixed(4)),
                loanId: a.loanId,
                loanOffsetPrincipal: new Prisma.Decimal(a.loanOffsetPrincipal.toFixed(4)),
                loanOffsetInterest: new Prisma.Decimal(a.loanOffsetInterest.toFixed(4)),
                loanOffsetPenalties: new Prisma.Decimal(a.loanOffsetPenalties.toFixed(4)),
                totalLoanOffset: new Prisma.Decimal(a.totalLoanOffset.toFixed(4)),
                netPayable: new Prisma.Decimal(a.netPayable.toFixed(4)),
                paymentStatus: a.paymentStatus,
              })),
            },
          },
          include: {
            allocations: {
              include: { user: { select: { id: true, fullName: true, email: true } } },
            },
          },
        });

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'SHARE_DISTRIBUTION_CREATED',
            resourceType: 'Distribution',
            resourceId: dist.id,
            newValues: {
              allocationMethod: method,
              distributableSurplus: formatMoneyString(surplus),
              distributedAmount: formatMoneyString(distributedAmount),
              totalLoanOffsets: formatMoneyString(totalLoanOffsets),
              netPayableAmount: formatMoneyString(netPayableAmount),
            },
          },
          tx,
        );

        return dist;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async approveDistribution(
    accountId: string,
    distributionId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: ApproveDistributionDto,
  ) {
    this.ensureActiveShareAccount(context);

    const accountConfig = await this.prisma.accountConfiguration.findUnique({
      where: { financialAccountId: accountId },
    });
    const paymentMethod = dto.paymentMethod ?? PaymentMethod.BANK_TRANSFER;
    const assetCode = this.ledgerService.getAssetCodeForPaymentMethod(paymentMethod);

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        const dist = await tx.distribution.findFirst({
          where: { id: distributionId, financialAccountId: accountId },
          include: { allocations: true },
        });
        if (!dist) {
          throw new NotFoundException('Distribution not found.');
        }
        if (dist.status === DistributionStatus.DISTRIBUTED) {
          throw new ConflictException('Distribution has already been approved and posted.');
        }
        if (dist.status !== DistributionStatus.PENDING_APPROVAL) {
          throw new BadRequestException(`Cannot approve distribution in status ${dist.status}.`);
        }
        if (dist.createdById === actorUserId && !accountConfig?.allowSelfApproval) {
          throw new ForbiddenException(
            'Self-approval is disabled: distribution creator cannot approve their own distribution.',
          );
        }

        // Apply loan offsets atomically so debt is never deducted twice
        for (const alloc of dist.allocations) {
          const offsetTotal = toDecimal((alloc.totalLoanOffset ?? 0).toString());
          if (alloc.loanId && offsetTotal.greaterThan(0)) {
            const loan = await tx.loan.findUnique({ where: { id: alloc.loanId } });
            if (loan && loan.status !== LoanStatus.PAID_OFF) {
              const offPrin = Decimal.min(
                toDecimal((alloc.loanOffsetPrincipal ?? 0).toString()),
                toDecimal(loan.outstandingPrincipal.toString()),
              );
              const offInt = Decimal.min(
                toDecimal((alloc.loanOffsetInterest ?? 0).toString()),
                toDecimal(loan.outstandingInterest.toString()),
              );
              const offPen = Decimal.min(
                toDecimal((alloc.loanOffsetPenalties ?? 0).toString()),
                toDecimal((loan.outstandingPenalties ?? 0).toString()),
              );
              const actualOffset = offPrin.plus(offInt).plus(offPen);

              if (actualOffset.greaterThan(0)) {
                const nextPrin = toDecimal(loan.outstandingPrincipal.toString()).minus(offPrin);
                const nextInt = toDecimal(loan.outstandingInterest.toString()).minus(offInt);
                const nextPen = toDecimal((loan.outstandingPenalties ?? 0).toString()).minus(offPen);
                const nextLoanStatus =
                  nextPrin.equals(0) && nextInt.equals(0) && nextPen.equals(0)
                    ? LoanStatus.PAID_OFF
                    : loan.status;

                // Post non-cash settlement offset on pool ledger
                const poolOffsetTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
                  financialAccountId: accountId,
                  groupId: context.groupId,
                  currency: context.currency,
                  actorUserId,
                  category: TransactionCategory.ADJUSTMENT,
                  amount: actualOffset,
                  description: `End-of-period loan settlement offset for loan ${loan.id}`,
                  transactionDate: new Date(),
                  lines: [
                    {
                      ledgerCode: '5100',
                      debitAmount: actualOffset,
                      creditAmount: new Decimal(0),
                      memo: 'Settlement entitlement applied to member loan offset',
                    },
                    ...(offPrin.greaterThan(0)
                      ? [
                          {
                            ledgerCode: '1210',
                            debitAmount: new Decimal(0),
                            creditAmount: offPrin,
                            memo: 'Loan principal recovered via settlement offset',
                          },
                        ]
                      : []),
                    ...(offInt.greaterThan(0)
                      ? [
                          {
                            ledgerCode: '4100',
                            debitAmount: new Decimal(0),
                            creditAmount: offInt,
                            memo: 'Loan interest recovered via settlement offset',
                          },
                        ]
                      : []),
                    ...(offPen.greaterThan(0)
                      ? [
                          {
                            ledgerCode: '4200',
                            debitAmount: new Decimal(0),
                            creditAmount: offPen,
                            memo: 'Loan penalty recovered via settlement offset',
                          },
                        ]
                      : []),
                  ],
                });

                // Post matching non-cash settlement on Savings & Lending account
                const loanOffsetTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
                  financialAccountId: loan.financialAccountId,
                  groupId: context.groupId,
                  currency: context.currency,
                  actorUserId,
                  category: TransactionCategory.LOAN_REPAYMENT,
                  amount: actualOffset,
                  description: `Loan settled via Share-Based Savings period offset`,
                  transactionDate: new Date(),
                  lines: [
                    {
                      ledgerCode: '2210',
                      debitAmount: actualOffset,
                      creditAmount: new Decimal(0),
                      memo: 'Due to funding pool reduced via member settlement offset',
                    },
                    {
                      ledgerCode: '1200',
                      debitAmount: new Decimal(0),
                      creditAmount: actualOffset,
                      memo: 'Loan receivable settled via period offset',
                    },
                  ],
                });

                await tx.loanRepayment.create({
                  data: {
                    loanId: loan.id,
                    transactionId: loanOffsetTx.id,
                    poolRepaymentTxId: poolOffsetTx.id,
                    totalAmount: new Prisma.Decimal(actualOffset.toFixed(4)),
                    allocatedToPrincipal: new Prisma.Decimal(offPrin.toFixed(4)),
                    allocatedToInterest: new Prisma.Decimal(offInt.toFixed(4)),
                    allocatedToPenalties: new Prisma.Decimal(offPen.toFixed(4)),
                    recordedById: actorUserId,
                    repaidAt: new Date(),
                  },
                });

                await tx.loan.update({
                  where: { id: loan.id },
                  data: {
                    outstandingPrincipal: new Prisma.Decimal(nextPrin.toFixed(4)),
                    outstandingInterest: new Prisma.Decimal(nextInt.toFixed(4)),
                    outstandingPenalties: new Prisma.Decimal(nextPen.toFixed(4)),
                    status: nextLoanStatus,
                  },
                });
              }
            }
          }
        }

        const totalNetPayable = dist.allocations.reduce(
          (acc, a) => acc.plus(toDecimal((a.netPayable ?? a.amount).toString())),
          new Decimal(0),
        );
        const distributedAmount = toDecimal(dist.distributedAmount.toString());
        const payoutAmount = dto.approveOnly ? new Decimal(0) : totalNetPayable;

        let ledgerTxId: string | null = null;
        if (!dto.approveOnly && payoutAmount.greaterThan(0)) {
          const cashAvailable = await this.getPoolCashAvailable(accountId);
          if (payoutAmount.greaterThan(cashAvailable)) {
            throw new BadRequestException(
              `Insufficient pool cash (${formatMoneyString(cashAvailable)}) to pay out ${formatMoneyString(payoutAmount)}. Outstanding loan receivables cannot be paid out as cash; approve settlement first and pay members as cash becomes available.`,
            );
          }
          const ledgerTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
            financialAccountId: accountId,
            groupId: context.groupId,
            currency: context.currency,
            actorUserId,
            category: TransactionCategory.DISTRIBUTION,
            amount: payoutAmount,
            description: `Shareholder surplus distribution (${dist.allocations.length} members)`,
            transactionDate: new Date(),
            paymentMethod,
            externalReference: dto.paymentReference,
            idempotencyKey: dto.idempotencyKey,
            lines: [
              {
                ledgerCode: '5100',
                debitAmount: payoutAmount,
                creditAmount: new Decimal(0),
                memo: 'Surplus distribution to shareholders',
              },
              {
                ledgerCode: assetCode,
                debitAmount: new Decimal(0),
                creditAmount: payoutAmount,
                memo: `Distribution payout (${paymentMethod})`,
              },
            ],
          });
          ledgerTxId = ledgerTx.id;

          for (const alloc of dist.allocations) {
            const np = toDecimal((alloc.netPayable ?? alloc.amount).toString());
            if (np.greaterThan(0)) {
              await tx.distributionAllocation.update({
                where: { id: alloc.id },
                data: {
                  paidAmount: new Prisma.Decimal(np.toFixed(4)),
                  paymentStatus: SettlementPaymentStatus.PAID,
                  paidAt: new Date(),
                },
              });
            }
          }
        }

        const nextDistStatus = dto.approveOnly
          ? DistributionStatus.APPROVED
          : DistributionStatus.DISTRIBUTED;

        const updated = await tx.distribution.update({
          where: { id: dist.id },
          data: {
            status: nextDistStatus,
            approvedById: actorUserId,
            approvedAt: new Date(),
            ...(dto.approveOnly ? {} : { settledAt: new Date() }),
          },
          include: {
            allocations: {
              include: { user: { select: { id: true, fullName: true, email: true } } },
            },
          },
        });

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: dto.approveOnly ? 'SHARE_SETTLEMENT_APPROVED' : 'SHARE_DISTRIBUTION_APPROVED',
            resourceType: 'Distribution',
            resourceId: dist.id,
            newValues: {
              distributedAmount: formatMoneyString(distributedAmount),
              payoutAmount: formatMoneyString(payoutAmount),
              transactionId: ledgerTxId,
            },
          },
          tx,
        );

        return updated;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async paySettlementAllocation(
    accountId: string,
    distributionId: string,
    allocationId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: { paymentMethod: PaymentMethod; paymentReference?: string; idempotencyKey?: string },
  ) {
    this.ensureActiveShareAccount(context);
    const assetCode = this.ledgerService.getAssetCodeForPaymentMethod(dto.paymentMethod);

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        const dist = await tx.distribution.findFirst({
          where: { id: distributionId, financialAccountId: accountId },
        });
        if (!dist) {
          throw new NotFoundException('Distribution/settlement not found.');
        }
        if (
          dist.status !== DistributionStatus.APPROVED &&
          dist.status !== DistributionStatus.DISTRIBUTED
        ) {
          throw new BadRequestException('Settlement must be approved before recording payouts.');
        }

        const alloc = await tx.distributionAllocation.findFirst({
          where: { id: allocationId, distributionId: dist.id },
        });
        if (!alloc) {
          throw new NotFoundException('Member settlement allocation not found.');
        }
        if (alloc.paymentStatus === SettlementPaymentStatus.PAID) {
          throw new ConflictException('Member settlement has already been paid.');
        }
        const netPayable = toDecimal(alloc.netPayable.toString());
        if (netPayable.lessThanOrEqualTo(0)) {
          throw new BadRequestException('Net payable is zero (fully offset by loan balance).');
        }
        const cashAvailable = await this.getPoolCashAvailable(accountId);
        if (netPayable.greaterThan(cashAvailable)) {
          throw new BadRequestException(
            `Insufficient pool cash (${formatMoneyString(cashAvailable)}) for member payout (${formatMoneyString(netPayable)}).`,
          );
        }

        const ledgerTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
          financialAccountId: accountId,
          groupId: context.groupId,
          currency: context.currency,
          actorUserId,
          category: TransactionCategory.DISTRIBUTION,
          amount: netPayable,
          description: `Member settlement payout`,
          transactionDate: new Date(),
          paymentMethod: dto.paymentMethod,
          externalReference: dto.paymentReference,
          idempotencyKey: dto.idempotencyKey,
          lines: [
            {
              ledgerCode: '5100',
              debitAmount: netPayable,
              creditAmount: new Decimal(0),
              memo: 'Member end-of-period settlement payout',
            },
            {
              ledgerCode: assetCode,
              debitAmount: new Decimal(0),
              creditAmount: netPayable,
              memo: `Settlement payout (${dto.paymentMethod})`,
            },
          ],
        });

        const updatedAlloc = await tx.distributionAllocation.update({
          where: { id: alloc.id },
          data: {
            paidAmount: new Prisma.Decimal(netPayable.toFixed(4)),
            paymentStatus: SettlementPaymentStatus.PAID,
            paidAt: new Date(),
            transactionId: ledgerTx.id,
          },
          include: { user: { select: { id: true, fullName: true, email: true } } },
        });

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'SETTLEMENT_ALLOCATION_PAID',
            resourceType: 'DistributionAllocation',
            resourceId: alloc.id,
            newValues: {
              userId: alloc.userId,
              paidAmount: formatMoneyString(netPayable),
              transactionId: ledgerTx.id,
            },
          },
          tx,
        );

        return updatedAlloc;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  private async getPoolCashAvailable(accountId: string): Promise<Decimal> {
    const ledgerSummary = await this.ledgerService.getAccountLedgerSummary(accountId);
    const cashAccounts = (ledgerSummary.accounts ?? []).filter(
      (a) => a.code === '1000' || a.code === '1100',
    );
    return cashAccounts.length > 0
      ? cashAccounts.reduce((acc, a) => acc.plus(toDecimal(a.balance)), new Decimal(0))
      : toDecimal(ledgerSummary.recordedBalance ?? '0');
  }

  private ensureActiveShareAccount(context: ActiveAccountContext) {
    if (context.accountType !== AccountType.SHARE_SAVINGS) {
      throw new BadRequestException(
        'Share workflows are only supported on SHARE_SAVINGS accounts.',
      );
    }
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
