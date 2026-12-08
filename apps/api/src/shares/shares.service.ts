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
  Prisma,
  ShareTransactionType,
  TransactionCategory,
} from '@prisma/client';
import Decimal from 'decimal.js';
import { AuditService } from '../audit/audit.service';
import { IdempotencyService } from '../common/idempotency/idempotency.service';
import { formatMoneyString, toDecimal } from '../common/money/money.util';
import { LedgerService } from '../ledger/ledger.service';
import { PrismaService } from '../prisma/prisma.service';
import { ActiveAccountContext } from '../rbac/rbac.service';
import {
  ApproveDistributionDto,
  CreateDistributionDto,
  PurchaseSharesDto,
  RedeemSharesDto,
  TransferSharesDto,
  UpsertShareConfigurationDto,
} from './dto/shares.dto';

@Injectable()
export class SharesService {
  private fallbackIdempotency?: IdempotencyService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledgerService: LedgerService,
    private readonly auditService: AuditService,
    @Optional() private readonly idempotencyService?: IdempotencyService,
  ) {}

  private get idempotency(): IdempotencyService {
    return this.idempotencyService ?? (this.fallbackIdempotency ??= new IdempotencyService());
  }

  async getShareSummary(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
  ) {
    const [config, shareholdings, ledgerSummary] = await Promise.all([
      this.prisma.shareConfiguration.findUnique({ where: { financialAccountId: accountId } }),
      this.prisma.memberShareholding.findMany({
        where: { financialAccountId: accountId },
        include: { user: { select: { id: true, fullName: true, email: true } } },
        orderBy: { totalShares: 'desc' },
      }),
      this.ledgerService.getAccountLedgerSummary(accountId),
    ]);

    let totalShares = new Decimal(0);
    let totalShareValue = new Decimal(0);
    for (const sh of shareholdings) {
      totalShares = totalShares.plus(toDecimal(sh.totalShares.toString()));
      totalShareValue = totalShareValue.plus(toDecimal(sh.totalValue.toString()));
    }

    const canSeeAll =
      context.permissions.includes('MANAGE_SHARES') ||
      context.permissions.includes('VIEW_MEMBER_CONTRIBUTIONS');

    const visibleShareholdings = canSeeAll
      ? shareholdings
      : shareholdings.filter((s) => s.userId === actorUserId);

    const myHolding = shareholdings.find((s) => s.userId === actorUserId);

    return {
      financialAccountId: accountId,
      currency: context.currency,
      configuration: config,
      totalShares: totalShares.toFixed(2),
      totalShareValue: formatMoneyString(totalShareValue),
      recordedBalance: ledgerSummary.recordedBalance,
      myShares: myHolding ? toDecimal(myHolding.totalShares.toString()).toFixed(2) : '0.00',
      myShareValue: myHolding
        ? formatMoneyString(myHolding.totalValue.toString())
        : '0.00',
      shareholdings: visibleShareholdings,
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

    return this.prisma.$transaction(
      async (tx) => {
        const config = await tx.shareConfiguration.upsert({
          where: { financialAccountId: accountId },
          update: {
            shareValue: new Prisma.Decimal(shareValue.toFixed(4)),
            minShares: dto.minShares ?? 1,
            maxShares: dto.maxShares ?? null,
            contributionFrequency: dto.contributionFrequency ?? ContributionFrequency.MONTHLY,
            allowTransfer: dto.allowTransfer ?? false,
            allowRedemption: dto.allowRedemption ?? false,
            distributionMethod: dto.distributionMethod ?? DistributionMethod.PROPORTIONAL_SHARES,
          },
          create: {
            financialAccountId: accountId,
            shareValue: new Prisma.Decimal(shareValue.toFixed(4)),
            minShares: dto.minShares ?? 1,
            maxShares: dto.maxShares ?? null,
            contributionFrequency: dto.contributionFrequency ?? ContributionFrequency.MONTHLY,
            allowTransfer: dto.allowTransfer ?? false,
            allowRedemption: dto.allowRedemption ?? false,
            distributionMethod: dto.distributionMethod ?? DistributionMethod.PROPORTIONAL_SHARES,
          },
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
              allowRedemption: config.allowRedemption,
            },
          },
          tx,
        );

        return config;
      },
      { maxWait: 10000, timeout: 20000 },
    );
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
        recordedBy: { select: { id: true, fullName: true } },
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
    if (targetUserId !== actorUserId && !context.permissions.includes('MANAGE_SHARES')) {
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

    const shares = this.parsePositiveDecimal(dto.shares, 'shares');
    const sharePrice = toDecimal(config.shareValue.toString());
    const totalAmount = shares.times(sharePrice).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const assetCode = this.ledgerService.getAssetCodeForPaymentMethod(dto.paymentMethod);
    const txDate = dto.transactionDate ? new Date(dto.transactionDate) : new Date();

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

            const ledgerTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
              financialAccountId: accountId,
              groupId: context.groupId,
              currency: context.currency,
              actorUserId,
              category: TransactionCategory.SHARE_PURCHASE,
              amount: totalAmount,
              description:
                dto.reason?.trim() ||
                `Purchase of ${shares.toString()} shares @ ${formatMoneyString(sharePrice)}`,
              transactionDate: txDate,
              paymentMethod: dto.paymentMethod,
              externalReference: dto.paymentReference,
              idempotencyKey: dto.idempotencyKey,
              lines: [
                {
                  ledgerCode: assetCode,
                  debitAmount: totalAmount,
                  creditAmount: new Decimal(0),
                  memo: `Share purchase receipt (${dto.paymentMethod})`,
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
            await tx.memberShareholding.upsert({
              where: {
                financialAccountId_userId: { financialAccountId: accountId, userId: targetUserId },
              },
              update: {
                totalShares: new Prisma.Decimal(nextShares.toFixed(4)),
                totalValue: new Prisma.Decimal(nextValue.toFixed(4)),
              },
              create: {
                financialAccountId: accountId,
                userId: targetUserId,
                totalShares: new Prisma.Decimal(nextShares.toFixed(4)),
                totalValue: new Prisma.Decimal(nextValue.toFixed(4)),
              },
            });

            const shareTx = await tx.shareTransaction.create({
              data: {
                financialAccountId: accountId,
                userId: targetUserId,
                transactionId: ledgerTx.id,
                type: currentShares.equals(0)
                  ? ShareTransactionType.PURCHASE
                  : ShareTransactionType.ADDITIONAL_PURCHASE,
                shares: new Prisma.Decimal(shares.toFixed(4)),
                sharePrice: new Prisma.Decimal(sharePrice.toFixed(4)),
                totalAmount: new Prisma.Decimal(totalAmount.toFixed(4)),
                reason: dto.reason?.trim() || null,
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
                action: 'SHARES_PURCHASED',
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

  async redeemShares(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: RedeemSharesDto,
  ) {
    this.ensureActiveShareAccount(context);
    const targetUserId = dto.userId ?? actorUserId;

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

            const nextShares = currentShares.minus(shares);
            const nextValue = nextShares.times(sharePrice).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
            await tx.memberShareholding.update({
              where: { id: holding!.id },
              data: {
                totalShares: new Prisma.Decimal(nextShares.toFixed(4)),
                totalValue: new Prisma.Decimal(nextValue.toFixed(4)),
              },
            });

            const shareTx = await tx.shareTransaction.create({
              data: {
                financialAccountId: accountId,
                userId: targetUserId,
                transactionId: ledgerTx.id,
                type: ShareTransactionType.REDEMPTION,
                shares: new Prisma.Decimal(shares.toFixed(4)),
                sharePrice: new Prisma.Decimal(sharePrice.toFixed(4)),
                totalAmount: new Prisma.Decimal(totalAmount.toFixed(4)),
                reason: dto.reason.trim(),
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

  async transferShares(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: TransferSharesDto,
  ) {
    this.ensureActiveShareAccount(context);
    const fromUserId = dto.fromUserId ?? actorUserId;
    const toUserId = dto.toUserId;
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
          },
        });

        const [outTx, inTx] = await Promise.all([
          tx.shareTransaction.create({
            data: {
              financialAccountId: accountId,
              userId: fromUserId,
              targetUserId: toUserId,
              type: ShareTransactionType.TRANSFER_OUT,
              shares: new Prisma.Decimal(shares.toFixed(4)),
              sharePrice: new Prisma.Decimal(sharePrice.toFixed(4)),
              totalAmount: new Prisma.Decimal(totalAmount.toFixed(4)),
              reason: dto.reason.trim(),
              recordedById: actorUserId,
            },
          }),
          tx.shareTransaction.create({
            data: {
              financialAccountId: accountId,
              userId: toUserId,
              targetUserId: fromUserId,
              type: ShareTransactionType.TRANSFER_IN,
              shares: new Prisma.Decimal(shares.toFixed(4)),
              sharePrice: new Prisma.Decimal(sharePrice.toFixed(4)),
              totalAmount: new Prisma.Decimal(totalAmount.toFixed(4)),
              reason: dto.reason.trim(),
              recordedById: actorUserId,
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

  async listDistributions(accountId: string) {
    return this.prisma.distribution.findMany({
      where: { financialAccountId: accountId },
      include: {
        createdBy: { select: { id: true, fullName: true } },
        approvedBy: { select: { id: true, fullName: true } },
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
    const totalIncome = toDecimal(dto.totalIncome.trim());
    const totalExpenses = toDecimal(dto.totalExpenses.trim());
    const distributedAmount = this.parsePositiveDecimal(
      dto.distributedAmount,
      'distributedAmount',
    );
    const surplus = totalIncome.minus(totalExpenses);

    if (surplus.lessThanOrEqualTo(0) || distributedAmount.greaterThan(surplus)) {
      throw new BadRequestException(
        `distributedAmount (${formatMoneyString(distributedAmount)}) cannot exceed distributable surplus (${formatMoneyString(surplus)}).`,
      );
    }

    const [config, holdings] = await Promise.all([
      this.prisma.shareConfiguration.findUnique({ where: { financialAccountId: accountId } }),
      this.prisma.memberShareholding.findMany({
        where: { financialAccountId: accountId },
        orderBy: { totalShares: 'desc' },
      }),
    ]);

    const eligible = holdings.filter((h) =>
      toDecimal(h.totalShares.toString()).greaterThan(0),
    );
    if (eligible.length === 0) {
      throw new BadRequestException('No eligible shareholders with positive shares.');
    }

    const totalEligibleShares = eligible.reduce(
      (acc, h) => acc.plus(toDecimal(h.totalShares.toString())),
      new Decimal(0),
    );

    const allocations = eligible.map((h) => {
      const shares = toDecimal(h.totalShares.toString());
      const rawAmount = distributedAmount
        .times(shares)
        .div(totalEligibleShares)
        .toDecimalPlaces(2, Decimal.ROUND_DOWN);
      return {
        userId: h.userId,
        eligibleShares: shares,
        amount: rawAmount,
      };
    });

    const allocatedSum = allocations.reduce((acc, a) => acc.plus(a.amount), new Decimal(0));
    const remainder = distributedAmount.minus(allocatedSum);
    if (remainder.greaterThan(0)) {
      allocations[0].amount = allocations[0].amount.plus(remainder);
    }

    return this.prisma.$transaction(
      async (tx) => {
        const dist = await tx.distribution.create({
          data: {
            financialAccountId: accountId,
            totalIncome: new Prisma.Decimal(totalIncome.toFixed(4)),
            totalExpenses: new Prisma.Decimal(totalExpenses.toFixed(4)),
            distributableSurplus: new Prisma.Decimal(surplus.toFixed(4)),
            distributedAmount: new Prisma.Decimal(distributedAmount.toFixed(4)),
            allocationMethod:
              config?.distributionMethod ?? DistributionMethod.PROPORTIONAL_SHARES,
            status: DistributionStatus.PENDING_APPROVAL,
            createdById: actorUserId,
            allocations: {
              create: allocations.map((a) => ({
                userId: a.userId,
                eligibleShares: new Prisma.Decimal(a.eligibleShares.toFixed(4)),
                amount: new Prisma.Decimal(a.amount.toFixed(4)),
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
              distributableSurplus: formatMoneyString(surplus),
              distributedAmount: formatMoneyString(distributedAmount),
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
    const assetCode = this.ledgerService.getAssetCodeForPaymentMethod(dto.paymentMethod);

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

        const distributedAmount = toDecimal(dist.distributedAmount.toString());

        const ledgerTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
          financialAccountId: accountId,
          groupId: context.groupId,
          currency: context.currency,
          actorUserId,
          category: TransactionCategory.DISTRIBUTION,
          amount: distributedAmount,
          description: `Shareholder surplus distribution (${dist.allocations.length} members)`,
          transactionDate: new Date(),
          paymentMethod: dto.paymentMethod,
          externalReference: dto.paymentReference,
          idempotencyKey: dto.idempotencyKey,
          lines: [
            {
              ledgerCode: '5100',
              debitAmount: distributedAmount,
              creditAmount: new Decimal(0),
              memo: 'Surplus distribution to shareholders',
            },
            {
              ledgerCode: assetCode,
              debitAmount: new Decimal(0),
              creditAmount: distributedAmount,
              memo: `Distribution payout (${dto.paymentMethod})`,
            },
          ],
        });

        const updated = await tx.distribution.update({
          where: { id: dist.id },
          data: {
            status: DistributionStatus.DISTRIBUTED,
            approvedById: actorUserId,
            approvedAt: new Date(),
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
            action: 'SHARE_DISTRIBUTION_APPROVED',
            resourceType: 'Distribution',
            resourceId: dist.id,
            newValues: {
              distributedAmount: formatMoneyString(distributedAmount),
              transactionId: ledgerTx.id,
            },
          },
          tx,
        );

        return updated;
      },
      { maxWait: 10000, timeout: 20000 },
    );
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
