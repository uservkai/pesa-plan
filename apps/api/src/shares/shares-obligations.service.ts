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
  ArrangementStatus,
  ContributionFrequency,
  ObligationStatus,
  PenaltyStatus,
  PenaltyType,
  Prisma,
  TransactionCategory,
  VerificationStatus,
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
  DisputePenaltyDto,
  RecordContributionPaymentDto,
  UpsertContributionArrangementDto,
  VerifyContributionPaymentDto,
  WaivePenaltyDto,
} from './dto/shares.dto';
import { generateObligationSlots } from './shares-schedule.util';

@Injectable()
export class SharesObligationsService {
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

  async listArrangements(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
  ) {
    const canSeeAll =
      context.permissions.includes('MANAGE_SHARES') ||
      context.permissions.includes('VIEW_MEMBER_CONTRIBUTIONS');

    return this.prisma.contributionArrangement.findMany({
      where: {
        financialAccountId: accountId,
        ...(canSeeAll ? {} : { userId: actorUserId }),
      },
      include: {
        user: { select: { id: true, fullName: true, email: true } },
        changedBy: { select: { id: true, fullName: true } },
        authorizedBy: { select: { id: true, fullName: true } },
        investmentPeriod: { select: { id: true, name: true, startDate: true, endDate: true } },
      },
      orderBy: [{ createdAt: 'desc' }],
    });
  }

  async upsertContributionArrangement(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: UpsertContributionArrangementDto,
  ) {
    this.ensureActiveShareAccount(context);
    const expectedAmount = this.parsePositiveDecimal(dto.expectedAmount, 'expectedAmount');
    const effectiveStart = new Date(dto.effectiveStartDate);
    if (Number.isNaN(effectiveStart.getTime())) {
      throw new BadRequestException('Invalid effectiveStartDate.');
    }

    const now = new Date();
    const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const isBackdated = Boolean(dto.isBackdated) || effectiveStart.getTime() < startOfToday.getTime();
    if (isBackdated && !dto.backdateReason?.trim() && !dto.changeReason?.trim()) {
      throw new BadRequestException(
        'A reason is required when creating or backdating a contribution arrangement.',
      );
    }

    const config = await this.prisma.shareConfiguration.findUnique({
      where: { financialAccountId: accountId },
    });

    let endDate = dto.endDate ? new Date(dto.endDate) : null;
    if (!endDate && dto.investmentPeriodId) {
      const period = await this.prisma.investmentPeriod.findFirst({
        where: { id: dto.investmentPeriodId, financialAccountId: accountId },
      });
      if (!period) {
        throw new NotFoundException('Investment period not found.');
      }
      endDate = period.endDate;
    }
    if (!endDate) {
      endDate = new Date(effectiveStart.getTime());
      endDate.setUTCFullYear(endDate.getUTCFullYear() + 1);
    }
    if (endDate.getTime() < effectiveStart.getTime()) {
      throw new BadRequestException('endDate cannot be earlier than effectiveStartDate.');
    }

    const dueDay = dto.dueDay ?? config?.contributionDueDay ?? 1;
    const graceDays = dto.graceDays ?? config?.contributionGraceDays ?? 5;
    const customIntervalDays = dto.customIntervalDays ?? config?.contributionCustomIntervalDays ?? null;

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        const existingActive = await tx.contributionArrangement.findFirst({
          where: {
            financialAccountId: accountId,
            userId: dto.userId,
            status: { in: [ArrangementStatus.ACTIVE, ArrangementStatus.UPCOMING, ArrangementStatus.PAUSED] },
          },
          orderBy: { createdAt: 'desc' },
        });

        if (existingActive) {
          await tx.contributionArrangement.update({
            where: { id: existingActive.id },
            data: { status: ArrangementStatus.SUPERSEDED },
          });
        }

        const isFuture = effectiveStart.getTime() > now.getTime();
        const status = dto.isPaused
          ? ArrangementStatus.PAUSED
          : isFuture
            ? ArrangementStatus.UPCOMING
            : ArrangementStatus.ACTIVE;

        const arrangement = await tx.contributionArrangement.create({
          data: {
            financialAccountId: accountId,
            userId: dto.userId,
            investmentPeriodId: dto.investmentPeriodId ?? null,
            expectedAmount: new Prisma.Decimal(expectedAmount.toFixed(4)),
            frequency: dto.frequency,
            dueDay,
            customIntervalDays,
            graceDays,
            effectiveStartDate: effectiveStart,
            endDate,
            isPaused: Boolean(dto.isPaused),
            isBackdated,
            backdateReason: dto.backdateReason?.trim() || null,
            authorizedById: isBackdated ? actorUserId : null,
            previousArrangementId: existingActive?.id ?? null,
            changeReason: dto.changeReason?.trim() || null,
            changedById: actorUserId,
            status,
          },
        });

        // Preserve any already-settled or partially paid obligations; only generate missing future/unpaid slots
        let generatedCount = 0;
        if (!dto.isPaused && dto.frequency !== ContributionFrequency.AD_HOC) {
          const existingObligations = await tx.contributionObligation.findMany({
            where: {
              financialAccountId: accountId,
              userId: dto.userId,
            },
            select: { periodLabel: true, status: true, paidAmount: true },
          });
          const protectedLabels = new Set(
            existingObligations
              .filter(
                (o) =>
                  o.status === ObligationStatus.PAID ||
                  o.status === ObligationStatus.PAID_IN_ADVANCE ||
                  o.status === ObligationStatus.PARTIAL ||
                  toDecimal(o.paidAmount.toString()).greaterThan(0),
              )
              .map((o) => o.periodLabel),
          );

          const slots = generateObligationSlots({
            startDate: effectiveStart,
            endDate,
            frequency: dto.frequency,
            dueDay,
            customIntervalDays,
            graceDays,
          });

          const toCreate = slots.filter((s) => !protectedLabels.has(s.periodLabel));
          if (toCreate.length > 0) {
            await tx.contributionObligation.createMany({
              data: toCreate.map((slot) => {
                let obStatus: ObligationStatus = ObligationStatus.DUE;
                if (slot.dueDate.getTime() > now.getTime()) {
                  obStatus = ObligationStatus.UPCOMING;
                } else if (slot.graceEndDate.getTime() < now.getTime()) {
                  obStatus = ObligationStatus.OVERDUE;
                }
                return {
                  financialAccountId: accountId,
                  arrangementId: arrangement.id,
                  investmentPeriodId: dto.investmentPeriodId ?? null,
                  userId: dto.userId,
                  periodIndex: slot.periodIndex,
                  periodLabel: slot.periodLabel,
                  dueDate: slot.dueDate,
                  effectiveDueDate: slot.effectiveDueDate,
                  graceEndDate: slot.graceEndDate,
                  expectedAmount: new Prisma.Decimal(expectedAmount.toFixed(4)),
                  status: obStatus,
                };
              }),
              skipDuplicates: true,
            });
            generatedCount = toCreate.length;
          }
        }

        // Update MemberShareholding commitmentStartDate if unset or backdated earlier
        const holding = await tx.memberShareholding.findUnique({
          where: {
            financialAccountId_userId: { financialAccountId: accountId, userId: dto.userId },
          },
        });
        if (holding) {
          if (
            !holding.commitmentStartDate ||
            (isBackdated && effectiveStart.getTime() < holding.commitmentStartDate.getTime())
          ) {
            await tx.memberShareholding.update({
              where: { id: holding.id },
              data: { commitmentStartDate: effectiveStart },
            });
          }
        } else {
          await tx.memberShareholding.create({
            data: {
              financialAccountId: accountId,
              userId: dto.userId,
              commitmentStartDate: effectiveStart,
            },
          });
        }

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: existingActive
              ? 'CONTRIBUTION_ARRANGEMENT_CHANGED'
              : 'CONTRIBUTION_ARRANGEMENT_CREATED',
            resourceType: 'ContributionArrangement',
            resourceId: arrangement.id,
            previousValues: existingActive
              ? {
                  expectedAmount: existingActive.expectedAmount.toString(),
                  frequency: existingActive.frequency,
                  isPaused: existingActive.isPaused,
                }
              : undefined,
            newValues: {
              userId: dto.userId,
              expectedAmount: formatMoneyString(expectedAmount),
              frequency: dto.frequency,
              effectiveStartDate: effectiveStart.toISOString(),
              isBackdated,
              generatedObligations: generatedCount,
              reason: dto.changeReason ?? dto.backdateReason ?? null,
            },
          },
          tx,
        );

        if (this.notificationsService && dto.userId !== actorUserId) {
          await this.notificationsService.create(
            {
              userId: dto.userId,
              groupId: context.groupId,
              financialAccountId: accountId,
              type: 'CONTRIBUTION_ARRANGEMENT_UPDATED',
              title: 'Periodic Contribution Schedule Updated',
              message: `Your periodic contribution obligation is set to ${context.currency} ${formatMoneyString(expectedAmount)} (${dto.frequency}) effective ${effectiveStart.toISOString().slice(0, 10)}.`,
              metadata: { arrangementId: arrangement.id, generatedObligations: generatedCount },
            },
            tx,
          );
        }

        return { arrangement, generatedObligations: generatedCount };
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async listObligations(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    userIdFilter?: string,
  ) {
    const canSeeAll =
      context.permissions.includes('MANAGE_SHARES') ||
      context.permissions.includes('VIEW_MEMBER_CONTRIBUTIONS');

    const effectiveUserId = canSeeAll ? userIdFilter : actorUserId;

    return this.prisma.contributionObligation.findMany({
      where: {
        financialAccountId: accountId,
        ...(effectiveUserId ? { userId: effectiveUserId } : {}),
      },
      include: {
        user: { select: { id: true, fullName: true, email: true } },
        penalties: true,
        allocations: {
          include: {
            payment: {
              select: {
                id: true,
                actualPaymentDate: true,
                paymentMethod: true,
                paymentReference: true,
                verificationStatus: true,
              },
            },
          },
        },
      },
      orderBy: [{ dueDate: 'asc' }, { periodIndex: 'asc' }],
    });
  }

  async listPayments(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
  ) {
    const canSeeAll =
      context.permissions.includes('MANAGE_SHARES') ||
      context.permissions.includes('VIEW_MEMBER_CONTRIBUTIONS');

    return this.prisma.contributionPayment.findMany({
      where: {
        financialAccountId: accountId,
        ...(canSeeAll ? {} : { userId: actorUserId }),
      },
      include: {
        user: { select: { id: true, fullName: true, email: true } },
        recordedBy: { select: { id: true, fullName: true } },
        verifiedBy: { select: { id: true, fullName: true } },
        transaction: { select: { id: true, transactionNumber: true, status: true } },
        allocations: {
          include: {
            obligation: {
              select: { id: true, periodLabel: true, dueDate: true, status: true },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async recordContributionPayment(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: RecordContributionPaymentDto,
  ) {
    this.ensureActiveShareAccount(context);
    const targetUserId = dto.userId ?? actorUserId;
    const isOfficial =
      context.permissions.includes('MANAGE_SHARES') ||
      context.permissions.includes('MANAGE_TRANSACTIONS');

    if (targetUserId !== actorUserId && !isOfficial) {
      throw new ForbiddenException(
        'Recording contribution payments for other members requires MANAGE_SHARES permission.',
      );
    }

    const config = await this.prisma.shareConfiguration.findUnique({
      where: { financialAccountId: accountId },
    });

    if (!isOfficial && !config?.allowMemberPaymentSubmission) {
      throw new ForbiddenException(
        'Member self-submission of contribution payments is disabled in account rules.',
      );
    }

    const amount = this.parsePositiveDecimal(dto.amount, 'Payment amount');
    const actualPaymentDate = dto.actualPaymentDate ? new Date(dto.actualPaymentDate) : new Date();
    const requiresVerification = !isOfficial && (config?.requirePaymentVerification ?? true);

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        const { idempotencyKey: _ignored, ...payloadForHash } = dto;
        return this.idempotency.executeInTx(tx, {
          financialAccountId: accountId,
          scope: 'SHARE_CONTRIBUTION_PAYMENT',
          idempotencyKey: dto.idempotencyKey,
          payload: payloadForHash,
          operation: async () => {
            const payment = await tx.contributionPayment.create({
              data: {
                financialAccountId: accountId,
                userId: targetUserId,
                amount: new Prisma.Decimal(amount.toFixed(4)),
                paymentMethod: dto.paymentMethod,
                paymentReference: dto.paymentReference?.trim() || null,
                actualPaymentDate,
                recordedById: actorUserId,
                verificationStatus: requiresVerification
                  ? VerificationStatus.PENDING_VERIFICATION
                  : VerificationStatus.VERIFIED,
                verifiedById: requiresVerification ? null : actorUserId,
                verifiedAt: requiresVerification ? null : new Date(),
                notes: dto.notes?.trim() || null,
              },
            });

            if (requiresVerification) {
              await this.auditService.log(
                {
                  actorUserId,
                  groupId: context.groupId,
                  financialAccountId: accountId,
                  action: 'CONTRIBUTION_PAYMENT_SUBMITTED',
                  resourceType: 'ContributionPayment',
                  resourceId: payment.id,
                  newValues: {
                    userId: targetUserId,
                    amount: formatMoneyString(amount),
                    actualPaymentDate: actualPaymentDate.toISOString(),
                    status: VerificationStatus.PENDING_VERIFICATION,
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
                    type: 'CONTRIBUTION_PAYMENT_PENDING',
                    title: 'Contribution Payment Pending Verification',
                    message: `A member submitted a contribution payment of ${context.currency} ${formatMoneyString(amount)} for verification.`,
                    metadata: { paymentId: payment.id, userId: targetUserId },
                  },
                  tx,
                );
              }

              return payment;
            }

            return this.applyVerifiedPaymentInTx(tx, {
              accountId,
              context,
              actorUserId,
              paymentId: payment.id,
              targetUserId,
              amount,
              actualPaymentDate,
              paymentMethod: dto.paymentMethod,
              paymentReference: dto.paymentReference,
              obligationIds: dto.obligationIds,
              idempotencyKey: dto.idempotencyKey,
            });
          },
        });
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async verifyContributionPayment(
    accountId: string,
    paymentId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: VerifyContributionPaymentDto,
  ) {
    this.ensureActiveShareAccount(context);
    const accountConfig = await this.prisma.accountConfiguration.findUnique({
      where: { financialAccountId: accountId },
    });

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        const payment = await tx.contributionPayment.findFirst({
          where: { id: paymentId, financialAccountId: accountId },
        });
        if (!payment) {
          throw new NotFoundException('Contribution payment not found.');
        }
        if (payment.verificationStatus !== VerificationStatus.PENDING_VERIFICATION) {
          throw new ConflictException(
            `Payment has already been processed (status: ${payment.verificationStatus}).`,
          );
        }
        if (payment.recordedById === actorUserId && !accountConfig?.allowSelfApproval) {
          throw new ForbiddenException('Self-verification is disabled for submitted payments.');
        }

        if (dto.decision === 'DISPUTED') {
          const updated = await tx.contributionPayment.update({
            where: { id: payment.id },
            data: {
              verificationStatus: VerificationStatus.DISPUTED,
              verifiedById: actorUserId,
              verifiedAt: new Date(),
              notes: dto.notes?.trim() || payment.notes,
            },
          });

          await this.auditService.log(
            {
              actorUserId,
              groupId: context.groupId,
              financialAccountId: accountId,
              action: 'CONTRIBUTION_PAYMENT_DISPUTED',
              resourceType: 'ContributionPayment',
              resourceId: payment.id,
              newValues: { reason: dto.notes?.trim() || null },
            },
            tx,
          );

          return updated;
        }

        const updatedPayment = await tx.contributionPayment.update({
          where: { id: payment.id },
          data: {
            verificationStatus: VerificationStatus.VERIFIED,
            verifiedById: actorUserId,
            verifiedAt: new Date(),
          },
        });

        return this.applyVerifiedPaymentInTx(tx, {
          accountId,
          context,
          actorUserId,
          paymentId: updatedPayment.id,
          targetUserId: updatedPayment.userId,
          amount: toDecimal(updatedPayment.amount.toString()),
          actualPaymentDate: updatedPayment.actualPaymentDate,
          paymentMethod: updatedPayment.paymentMethod,
          paymentReference: updatedPayment.paymentReference ?? undefined,
        });
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  private async applyVerifiedPaymentInTx(
    tx: Prisma.TransactionClient,
    params: {
      accountId: string;
      context: ActiveAccountContext;
      actorUserId: string;
      paymentId: string;
      targetUserId: string;
      amount: Decimal;
      actualPaymentDate: Date;
      paymentMethod: RecordContributionPaymentDto['paymentMethod'];
      paymentReference?: string;
      obligationIds?: string[];
      idempotencyKey?: string;
    },
  ) {
    const {
      accountId,
      context,
      actorUserId,
      paymentId,
      targetUserId,
      amount,
      actualPaymentDate,
      paymentMethod,
      paymentReference,
      obligationIds,
      idempotencyKey,
    } = params;

    const obligations = await tx.contributionObligation.findMany({
      where: {
        financialAccountId: accountId,
        userId: targetUserId,
        status: {
          in: [
            ObligationStatus.OVERDUE,
            ObligationStatus.DUE,
            ObligationStatus.PARTIAL,
            ObligationStatus.UPCOMING,
          ],
        },
        ...(obligationIds && obligationIds.length > 0 ? { id: { in: obligationIds } } : {}),
      },
      orderBy: [{ dueDate: 'asc' }, { periodIndex: 'asc' }],
    });

    let remaining = amount;
    let totalToCapital = new Decimal(0);
    let totalToPenalty = new Decimal(0);
    let hasPrepayment = false;

    for (const ob of obligations) {
      if (remaining.lessThanOrEqualTo(0)) break;

      const penaltyOutstanding = Decimal.max(
        0,
        toDecimal(ob.penaltyAssessed.toString())
          .minus(toDecimal(ob.penaltyPaid.toString()))
          .minus(toDecimal(ob.penaltyWaived.toString())),
      );
      const principalOutstanding = Decimal.max(
        0,
        toDecimal(ob.expectedAmount.toString()).minus(toDecimal(ob.paidAmount.toString())),
      );

      let allocPenalty = new Decimal(0);
      let allocPrincipal = new Decimal(0);

      if (penaltyOutstanding.greaterThan(0) && remaining.greaterThan(0)) {
        allocPenalty = Decimal.min(remaining, penaltyOutstanding);
        remaining = remaining.minus(allocPenalty);
        totalToPenalty = totalToPenalty.plus(allocPenalty);
      }

      if (principalOutstanding.greaterThan(0) && remaining.greaterThan(0)) {
        allocPrincipal = Decimal.min(remaining, principalOutstanding);
        remaining = remaining.minus(allocPrincipal);
        totalToCapital = totalToCapital.plus(allocPrincipal);
      }

      if (allocPenalty.greaterThan(0) || allocPrincipal.greaterThan(0)) {
        await tx.contributionAllocation.create({
          data: {
            paymentId,
            obligationId: ob.id,
            allocatedAmount: new Prisma.Decimal(allocPrincipal.toFixed(4)),
            allocatedToPenalty: new Prisma.Decimal(allocPenalty.toFixed(4)),
          },
        });

        const nextPaid = toDecimal(ob.paidAmount.toString()).plus(allocPrincipal);
        const nextPenaltyPaid = toDecimal(ob.penaltyPaid.toString()).plus(allocPenalty);
        const isFullyPaid = nextPaid.greaterThanOrEqualTo(toDecimal(ob.expectedAmount.toString()));
        const isFutureDue = ob.dueDate.getTime() > actualPaymentDate.getTime();
        if (isFutureDue && isFullyPaid) {
          hasPrepayment = true;
        }

        const nextStatus = isFullyPaid
          ? isFutureDue
            ? ObligationStatus.PAID_IN_ADVANCE
            : ObligationStatus.PAID
          : nextPaid.greaterThan(0)
            ? ObligationStatus.PARTIAL
            : ob.status;

        await tx.contributionObligation.update({
          where: { id: ob.id },
          data: {
            paidAmount: new Prisma.Decimal(nextPaid.toFixed(4)),
            penaltyPaid: new Prisma.Decimal(nextPenaltyPaid.toFixed(4)),
            status: nextStatus,
            isPrepaid: ob.isPrepaid || (isFutureDue && allocPrincipal.greaterThan(0)),
          },
        });

        if (allocPenalty.greaterThan(0)) {
          const openPenalties = await tx.obligationPenalty.findMany({
            where: {
              obligationId: ob.id,
              status: { in: [PenaltyStatus.ASSESSED, PenaltyStatus.PARTIAL] },
            },
            orderBy: { assessedAt: 'asc' },
          });
          let penRem = allocPenalty;
          for (const pen of openPenalties) {
            if (penRem.lessThanOrEqualTo(0)) break;
            const due = Decimal.max(
              0,
              toDecimal(pen.amount.toString())
                .minus(toDecimal(pen.collectedAmount.toString()))
                .minus(toDecimal(pen.waivedAmount.toString())),
            );
            const take = Decimal.min(penRem, due);
            if (take.greaterThan(0)) {
              const nextColl = toDecimal(pen.collectedAmount.toString()).plus(take);
              const nextPenStatus = nextColl
                .plus(toDecimal(pen.waivedAmount.toString()))
                .greaterThanOrEqualTo(toDecimal(pen.amount.toString()))
                ? PenaltyStatus.COLLECTED
                : PenaltyStatus.PARTIAL;
              await tx.obligationPenalty.update({
                where: { id: pen.id },
                data: {
                  collectedAmount: new Prisma.Decimal(nextColl.toFixed(4)),
                  status: nextPenStatus,
                },
              });
              penRem = penRem.minus(take);
            }
          }
        }
      }
    }

    const unallocatedCredit = remaining;
    if (unallocatedCredit.greaterThan(0)) {
      hasPrepayment = true;
    }

    const assetCode = this.ledgerService.getAssetCodeForPaymentMethod(paymentMethod);
    const lines: Array<{
      ledgerCode: string;
      debitAmount: Decimal;
      creditAmount: Decimal;
      memo?: string;
    }> = [
      {
        ledgerCode: assetCode,
        debitAmount: amount,
        creditAmount: new Decimal(0),
        memo: `Periodic contribution receipt (${paymentMethod})`,
      },
    ];

    if (totalToCapital.greaterThan(0)) {
      lines.push({
        ledgerCode: '3100',
        debitAmount: new Decimal(0),
        creditAmount: totalToCapital,
        memo: 'Member periodic investment capital contribution',
      });
    }
    if (totalToPenalty.greaterThan(0)) {
      lines.push({
        ledgerCode: '4200',
        debitAmount: new Decimal(0),
        creditAmount: totalToPenalty,
        memo: 'Overdue contribution penalty collected',
      });
    }
    if (unallocatedCredit.greaterThan(0)) {
      lines.push({
        ledgerCode: '2200',
        debitAmount: new Decimal(0),
        creditAmount: unallocatedCredit,
        memo: 'Unapplied member prepayment credit',
      });
    }

    const ledgerTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
      financialAccountId: accountId,
      groupId: context.groupId,
      currency: context.currency,
      actorUserId,
      category: TransactionCategory.CONTRIBUTION,
      amount,
      description: `Member periodic contribution (${formatMoneyString(totalToCapital)} capital, ${formatMoneyString(totalToPenalty)} penalty, ${formatMoneyString(unallocatedCredit)} credit)`,
      transactionDate: actualPaymentDate,
      paymentMethod,
      externalReference: paymentReference,
      idempotencyKey,
      lines,
    });

    const finalizedPayment = await tx.contributionPayment.update({
      where: { id: paymentId },
      data: {
        transactionId: ledgerTx.id,
        unallocatedCredit: new Prisma.Decimal(unallocatedCredit.toFixed(4)),
        isPrepayment: hasPrepayment,
      },
      include: {
        user: { select: { id: true, fullName: true, email: true } },
        allocations: {
          include: {
            obligation: { select: { id: true, periodLabel: true, dueDate: true, status: true } },
          },
        },
        transaction: { select: { id: true, transactionNumber: true, status: true } },
      },
    });

    const existingHolding = await tx.memberShareholding.findUnique({
      where: {
        financialAccountId_userId: { financialAccountId: accountId, userId: targetUserId },
      },
    });
    if (existingHolding) {
      await tx.memberShareholding.update({
        where: { id: existingHolding.id },
        data: {
          capitalContributed: new Prisma.Decimal(
            toDecimal(existingHolding.capitalContributed.toString())
              .plus(totalToCapital)
              .toFixed(4),
          ),
          unappliedCredit: new Prisma.Decimal(
            toDecimal(existingHolding.unappliedCredit.toString())
              .plus(unallocatedCredit)
              .toFixed(4),
          ),
          lastPaymentDate: actualPaymentDate,
        },
      });
    } else {
      await tx.memberShareholding.create({
        data: {
          financialAccountId: accountId,
          userId: targetUserId,
          capitalContributed: new Prisma.Decimal(totalToCapital.toFixed(4)),
          unappliedCredit: new Prisma.Decimal(unallocatedCredit.toFixed(4)),
          lastPaymentDate: actualPaymentDate,
        },
      });
    }

    await this.auditService.log(
      {
        actorUserId,
        groupId: context.groupId,
        financialAccountId: accountId,
        action: 'CONTRIBUTION_PAYMENT_VERIFIED',
        resourceType: 'ContributionPayment',
        resourceId: finalizedPayment.id,
        newValues: {
          userId: targetUserId,
          amount: formatMoneyString(amount),
          capitalAllocated: formatMoneyString(totalToCapital),
          penaltyCollected: formatMoneyString(totalToPenalty),
          unallocatedCredit: formatMoneyString(unallocatedCredit),
          transactionId: ledgerTx.id,
        },
      },
      tx,
    );

    return finalizedPayment;
  }

  async assessOverduePenalties(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
  ) {
    this.ensureActiveShareAccount(context);
    const config = await this.prisma.shareConfiguration.findUnique({
      where: { financialAccountId: accountId },
    });
    if (!config || !config.penaltiesEnabled) {
      throw new BadRequestException('Penalties are not enabled for this account.');
    }

    const now = new Date();
    const overdueCandidates = await this.prisma.contributionObligation.findMany({
      where: {
        financialAccountId: accountId,
        graceEndDate: { lt: now },
        isPrepaid: false,
        status: {
          in: [ObligationStatus.DUE, ObligationStatus.PARTIAL, ObligationStatus.OVERDUE],
        },
      },
      include: { penalties: true },
    });

    let assessedCount = 0;
    const assessedPenalties: Array<{ id: string; obligationId: string; amount: string }> = [];

    await this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        for (const ob of overdueCandidates) {
          const outstandingPrincipal = Decimal.max(
            0,
            toDecimal(ob.expectedAmount.toString()).minus(toDecimal(ob.paidAmount.toString())),
          );
          if (outstandingPrincipal.lessThanOrEqualTo(0)) continue;
          if (!config.penaltyRecurring && ob.penalties.length > 0) continue;
          if (!config.penaltyOnPartialPayment && toDecimal(ob.paidAmount.toString()).greaterThan(0)) {
            continue;
          }

          const base = config.penaltyCompounding
            ? outstandingPrincipal.plus(
                Decimal.max(
                  0,
                  toDecimal(ob.penaltyAssessed.toString())
                    .minus(toDecimal(ob.penaltyPaid.toString()))
                    .minus(toDecimal(ob.penaltyWaived.toString())),
                ),
              )
            : outstandingPrincipal;

          let penaltyAmt =
            config.penaltyType === PenaltyType.FIXED
              ? toDecimal(config.penaltyAmount.toString())
              : base
                  .times(toDecimal(config.penaltyAmount.toString()))
                  .div(100)
                  .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

          if (config.penaltyMaxCap !== null) {
            const cap = toDecimal(config.penaltyMaxCap.toString());
            const existingAssessed = toDecimal(ob.penaltyAssessed.toString());
            const remainingCap = Decimal.max(0, cap.minus(existingAssessed));
            penaltyAmt = Decimal.min(penaltyAmt, remainingCap);
          }

          if (penaltyAmt.lessThanOrEqualTo(0)) continue;

          const pen = await tx.obligationPenalty.create({
            data: {
              financialAccountId: accountId,
              obligationId: ob.id,
              userId: ob.userId,
              amount: new Prisma.Decimal(penaltyAmt.toFixed(4)),
              status: PenaltyStatus.ASSESSED,
              assessedAt: now,
            },
          });

          await tx.contributionObligation.update({
            where: { id: ob.id },
            data: {
              penaltyAssessed: new Prisma.Decimal(
                toDecimal(ob.penaltyAssessed.toString()).plus(penaltyAmt).toFixed(4),
              ),
              status: ObligationStatus.OVERDUE,
            },
          });

          assessedCount += 1;
          assessedPenalties.push({
            id: pen.id,
            obligationId: ob.id,
            amount: formatMoneyString(penaltyAmt),
          });
        }

        if (assessedCount > 0) {
          await this.auditService.log(
            {
              actorUserId,
              groupId: context.groupId,
              financialAccountId: accountId,
              action: 'CONTRIBUTION_PENALTIES_ASSESSED',
              resourceType: 'ObligationPenalty',
              newValues: { assessedCount, penalties: assessedPenalties },
            },
            tx,
          );
        }
      },
      { maxWait: 10000, timeout: 20000 },
    );

    return { assessedCount, penalties: assessedPenalties };
  }

  async listPenalties(accountId: string, actorUserId: string, context: ActiveAccountContext) {
    const canSeeAll =
      context.permissions.includes('MANAGE_SHARES') ||
      context.permissions.includes('VIEW_MEMBER_CONTRIBUTIONS');

    return this.prisma.obligationPenalty.findMany({
      where: {
        financialAccountId: accountId,
        ...(canSeeAll ? {} : { userId: actorUserId }),
      },
      include: {
        user: { select: { id: true, fullName: true, email: true } },
        obligation: { select: { id: true, periodLabel: true, dueDate: true } },
        waivedBy: { select: { id: true, fullName: true } },
      },
      orderBy: { assessedAt: 'desc' },
    });
  }

  async waivePenalty(
    accountId: string,
    penaltyId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: WaivePenaltyDto,
  ) {
    this.ensureActiveShareAccount(context);
    const accountConfig = await this.prisma.accountConfiguration.findUnique({
      where: { financialAccountId: accountId },
    });

    return this.prisma.$transaction(
      async (tx) => {
        const pen = await tx.obligationPenalty.findFirst({
          where: { id: penaltyId, financialAccountId: accountId },
        });
        if (!pen) {
          throw new NotFoundException('Penalty record not found.');
        }
        if (pen.userId === actorUserId && !accountConfig?.allowSelfApproval) {
          throw new ForbiddenException('Members cannot waive their own penalties.');
        }
        if (pen.status === PenaltyStatus.WAIVED || pen.status === PenaltyStatus.COLLECTED) {
          throw new ConflictException(`Penalty is already ${pen.status}.`);
        }

        const remainingWaivable = Decimal.max(
          0,
          toDecimal(pen.amount.toString())
            .minus(toDecimal(pen.collectedAmount.toString()))
            .minus(toDecimal(pen.waivedAmount.toString())),
        );
        if (remainingWaivable.lessThanOrEqualTo(0)) {
          throw new BadRequestException('No remaining penalty balance to waive.');
        }

        const nextWaived = toDecimal(pen.waivedAmount.toString()).plus(remainingWaivable);
        const updated = await tx.obligationPenalty.update({
          where: { id: pen.id },
          data: {
            waivedAmount: new Prisma.Decimal(nextWaived.toFixed(4)),
            status: PenaltyStatus.WAIVED,
            waivedById: actorUserId,
            waivedAt: new Date(),
            waiveReason: dto.reason.trim(),
          },
        });

        const ob = await tx.contributionObligation.findUnique({
          where: { id: pen.obligationId },
        });
        if (ob) {
          await tx.contributionObligation.update({
            where: { id: ob.id },
            data: {
              penaltyWaived: new Prisma.Decimal(
                toDecimal(ob.penaltyWaived.toString()).plus(remainingWaivable).toFixed(4),
              ),
            },
          });
        }

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'CONTRIBUTION_PENALTY_WAIVED',
            resourceType: 'ObligationPenalty',
            resourceId: pen.id,
            newValues: {
              waivedAmount: formatMoneyString(remainingWaivable),
              reason: dto.reason.trim(),
            },
          },
          tx,
        );

        if (this.notificationsService && pen.userId !== actorUserId) {
          await this.notificationsService.create(
            {
              userId: pen.userId,
              groupId: context.groupId,
              financialAccountId: accountId,
              type: 'PENALTY_WAIVED',
              title: 'Penalty Waived',
              message: `A penalty of ${context.currency} ${formatMoneyString(remainingWaivable)} has been waived. Reason: ${dto.reason.trim()}`,
              metadata: { penaltyId: pen.id },
            },
            tx,
          );
        }

        return updated;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async disputePenalty(
    accountId: string,
    penaltyId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: DisputePenaltyDto,
  ) {
    this.ensureActiveShareAccount(context);
    const pen = await this.prisma.obligationPenalty.findFirst({
      where: { id: penaltyId, financialAccountId: accountId },
    });
    if (!pen) {
      throw new NotFoundException('Penalty record not found.');
    }
    if (pen.userId !== actorUserId && !context.permissions.includes('MANAGE_SHARES')) {
      throw new ForbiddenException('You can only dispute your own penalties.');
    }
    if (pen.status === PenaltyStatus.WAIVED || pen.status === PenaltyStatus.COLLECTED) {
      throw new BadRequestException(`Cannot dispute a ${pen.status} penalty.`);
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.obligationPenalty.update({
        where: { id: pen.id },
        data: {
          status: PenaltyStatus.DISPUTED,
          disputeReason: dto.reason.trim(),
        },
      });

      await this.auditService.log(
        {
          actorUserId,
          groupId: context.groupId,
          financialAccountId: accountId,
          action: 'CONTRIBUTION_PENALTY_DISPUTED',
          resourceType: 'ObligationPenalty',
          resourceId: pen.id,
          newValues: { reason: dto.reason.trim() },
        },
        tx,
      );

      return updated;
    });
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
