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
  ContributionVisibility,
  ContributorType,
  ExpenseStatus,
  PledgeStatus,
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
  CreatePledgeDto,
  RecordContributionDto,
  ReverseContributionDto,
  UpsertFundraisingCampaignDto,
} from './dto/fundraising.dto';

@Injectable()
export class FundraisingService {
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

  async getFundraisingSummary(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
  ) {
    const account = await this.prisma.financialAccount.findUnique({
      where: { id: accountId },
      include: { fundraisingCampaign: true },
    });
    if (!account) {
      throw new NotFoundException('Financial account not found.');
    }

    const [pledges, contributions, expenses, ledgerSummary] = await Promise.all([
      this.prisma.pledge.findMany({
        where: { financialAccountId: accountId, status: { not: PledgeStatus.CANCELLED } },
        select: { amount: true, fulfilledAmount: true, memberUserId: true },
      }),
      this.prisma.contribution.findMany({
        where: {
          financialAccountId: accountId,
          verificationStatus: { not: VerificationStatus.REVERSED },
        },
        select: { amount: true, contributorUserId: true },
      }),
      this.prisma.expense.findMany({
        where: {
          financialAccountId: accountId,
          status: { in: [ExpenseStatus.APPROVED, ExpenseStatus.PAID] },
        },
        select: { amount: true, status: true },
      }),
      this.ledgerService.getAccountLedgerSummary(accountId),
    ]);

    let totalPledged = new Decimal(0);
    let outstandingPledges = new Decimal(0);
    let myTotalPledged = new Decimal(0);

    for (const p of pledges) {
      const amt = toDecimal(p.amount.toString());
      const fulfilled = toDecimal(p.fulfilledAmount.toString());
      totalPledged = totalPledged.plus(amt);
      const remaining = amt.minus(fulfilled);
      if (remaining.greaterThan(0)) {
        outstandingPledges = outstandingPledges.plus(remaining);
      }
      if (p.memberUserId === actorUserId) {
        myTotalPledged = myTotalPledged.plus(amt);
      }
    }

    let totalReceived = new Decimal(0);
    let myTotalContributed = new Decimal(0);
    for (const c of contributions) {
      const amt = toDecimal(c.amount.toString());
      totalReceived = totalReceived.plus(amt);
      if (c.contributorUserId === actorUserId) {
        myTotalContributed = myTotalContributed.plus(amt);
      }
    }

    let totalApprovedExpenses = new Decimal(0);
    let totalPaidExpenses = new Decimal(0);
    for (const e of expenses) {
      const amt = toDecimal(e.amount.toString());
      totalApprovedExpenses = totalApprovedExpenses.plus(amt);
      if (e.status === ExpenseStatus.PAID) {
        totalPaidExpenses = totalPaidExpenses.plus(amt);
      }
    }

    const targetAmount = account.fundraisingCampaign
      ? toDecimal(account.fundraisingCampaign.targetAmount.toString())
      : new Decimal(0);

    const completionPercentage = targetAmount.greaterThan(0)
      ? totalReceived.div(targetAmount).times(100).toDecimalPlaces(2).toFixed(2)
      : null;

    return {
      financialAccountId: account.id,
      name: account.name,
      description: account.description,
      currency: account.currency,
      contributionVisibility: account.contributionVisibility,
      campaign: account.fundraisingCampaign
        ? {
            id: account.fundraisingCampaign.id,
            targetAmount: formatMoneyString(targetAmount),
            startDate: account.fundraisingCampaign.startDate,
            endDate: account.fundraisingCampaign.endDate,
          }
        : null,
      targetAmount: formatMoneyString(targetAmount),
      totalPledged: formatMoneyString(totalPledged),
      totalReceived: formatMoneyString(totalReceived),
      outstandingPledges: formatMoneyString(outstandingPledges),
      totalApprovedExpenses: formatMoneyString(totalApprovedExpenses),
      totalPaidExpenses: formatMoneyString(totalPaidExpenses),
      remainingRecordedBalance: ledgerSummary.recordedBalance,
      completionPercentage,
      myTotalPledged: formatMoneyString(myTotalPledged),
      myTotalContributed: formatMoneyString(myTotalContributed),
      canViewIndividualContributions:
        account.contributionVisibility === ContributionVisibility.TRANSPARENT ||
        context.permissions.includes('VIEW_MEMBER_CONTRIBUTIONS'),
    };
  }

  async upsertCampaign(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: UpsertFundraisingCampaignDto,
  ) {
    if (context.accountType !== AccountType.FUNDRAISING) {
      throw new BadRequestException(
        'Fundraising campaigns can only be configured on FUNDRAISING accounts.',
      );
    }

    const target = this.parsePositiveMoney(dto.targetAmount, 'targetAmount');
    const startDate = new Date(dto.startDate);
    const endDate = dto.endDate ? new Date(dto.endDate) : null;
    if (endDate && endDate < startDate) {
      throw new BadRequestException('Campaign end date cannot be earlier than start date.');
    }

    return this.prisma.$transaction(
      async (tx) => {
        if (dto.name !== undefined || dto.description !== undefined) {
          await tx.financialAccount.update({
            where: { id: accountId },
            data: {
              ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
              ...(dto.description !== undefined
                ? { description: dto.description.trim() || null }
                : {}),
            },
          });
        }

        const campaign = await tx.fundraisingCampaign.upsert({
          where: { financialAccountId: accountId },
          update: {
            targetAmount: new Prisma.Decimal(target.toFixed(4)),
            startDate,
            endDate,
          },
          create: {
            financialAccountId: accountId,
            targetAmount: new Prisma.Decimal(target.toFixed(4)),
            startDate,
            endDate,
          },
        });

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'FUNDRAISING_CAMPAIGN_UPSERTED',
            resourceType: 'FundraisingCampaign',
            resourceId: campaign.id,
            newValues: {
              targetAmount: formatMoneyString(target),
              startDate: startDate.toISOString(),
              endDate: endDate ? endDate.toISOString() : null,
            },
          },
          tx,
        );

        return campaign;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async listPledges(accountId: string, actorUserId: string, context: ActiveAccountContext) {
    const account = await this.prisma.financialAccount.findUnique({
      where: { id: accountId },
      select: { contributionVisibility: true },
    });
    if (!account) {
      throw new NotFoundException('Financial account not found.');
    }

    const canSeeAll =
      account.contributionVisibility === ContributionVisibility.TRANSPARENT ||
      context.permissions.includes('VIEW_MEMBER_CONTRIBUTIONS');

    return this.prisma.pledge.findMany({
      where: {
        financialAccountId: accountId,
        ...(canSeeAll ? {} : { memberUserId: actorUserId }),
      },
      include: {
        member: { select: { id: true, fullName: true, email: true } },
        createdBy: { select: { id: true, fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createPledge(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: CreatePledgeDto,
  ) {
    this.ensureAccountActive(context);
    if (context.accountType !== AccountType.FUNDRAISING) {
      throw new BadRequestException('Pledges are only supported on FUNDRAISING accounts.');
    }

    const targetMemberId = dto.memberUserId ?? actorUserId;
    if (
      targetMemberId !== actorUserId &&
      !context.permissions.includes('RECORD_TRANSACTION') &&
      !context.permissions.includes('MANAGE_MEMBERS')
    ) {
      throw new ForbiddenException(
        'Recording a pledge on behalf of another member requires RECORD_TRANSACTION permission.',
      );
    }

    const amount = this.parsePositiveMoney(dto.amount, 'Pledge amount');

    let pledgerName = dto.pledgerName?.trim() || '';
    if (targetMemberId) {
      const user = await this.prisma.user.findUnique({
        where: { id: targetMemberId },
        select: { fullName: true },
      });
      if (!user) {
        throw new NotFoundException('Pledge member user not found.');
      }
      if (!pledgerName) {
        pledgerName = user.fullName;
      }
    }

    if (!pledgerName) {
      throw new BadRequestException('pledgerName is required.');
    }

    return this.prisma.$transaction(
      async (tx) => {
        const pledge = await tx.pledge.create({
          data: {
            financialAccountId: accountId,
            memberUserId: targetMemberId,
            pledgerName,
            pledgerContact: dto.pledgerContact?.trim() || null,
            amount: new Prisma.Decimal(amount.toFixed(4)),
            fulfilledAmount: new Prisma.Decimal('0.0000'),
            currency: context.currency,
            description: dto.description?.trim() || null,
            pledgeDate: dto.pledgeDate ? new Date(dto.pledgeDate) : new Date(),
            expectedDate: dto.expectedDate ? new Date(dto.expectedDate) : null,
            status: PledgeStatus.PENDING,
            createdById: actorUserId,
          },
          include: {
            member: { select: { id: true, fullName: true, email: true } },
          },
        });

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'PLEDGE_CREATED',
            resourceType: 'Pledge',
            resourceId: pledge.id,
            newValues: {
              pledgerName: pledge.pledgerName,
              amount: formatMoneyString(amount),
            },
          },
          tx,
        );

        if (this.notificationsService) {
          if (targetMemberId && targetMemberId !== actorUserId) {
            await this.notificationsService.create(
              {
                userId: targetMemberId,
                groupId: context.groupId,
                financialAccountId: accountId,
                type: 'PLEDGE_UPDATED',
                title: 'New Pledge Recorded',
                message: `A pledge of ${context.currency} ${formatMoneyString(amount)} was recorded under your name.`,
                metadata: { pledgeId: pledge.id },
              },
              tx,
            );
          }
          await this.notificationsService.notifyAccountMembers(
            accountId,
            {
              groupId: context.groupId,
              excludeUserId: actorUserId,
              requiredPermission: 'VIEW_SUMMARY',
              type: 'PLEDGE_UPDATED',
              title: 'New Fundraising Pledge',
              message: `${pledge.pledgerName} pledged ${context.currency} ${formatMoneyString(amount)}.`,
              metadata: { pledgeId: pledge.id },
            },
            tx,
          );
        }

        return pledge;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async cancelPledge(
    accountId: string,
    pledgeId: string,
    actorUserId: string,
    context: ActiveAccountContext,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        const pledge = await tx.pledge.findFirst({
          where: { id: pledgeId, financialAccountId: accountId },
        });
        if (!pledge) {
          throw new NotFoundException('Pledge not found.');
        }
        const isOwner = pledge.memberUserId === actorUserId || pledge.createdById === actorUserId;
        if (!isOwner && !context.permissions.includes('MANAGE_TRANSACTIONS')) {
          throw new ForbiddenException('You do not have permission to cancel this pledge.');
        }
        if (pledge.status === PledgeStatus.CANCELLED) {
          return pledge;
        }
        if (toDecimal(pledge.fulfilledAmount.toString()).greaterThan(0)) {
          throw new BadRequestException('Cannot cancel a pledge that already has contributions.');
        }

        const updated = await tx.pledge.update({
          where: { id: pledge.id },
          data: { status: PledgeStatus.CANCELLED },
        });
        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'PLEDGE_CANCELLED',
            resourceType: 'Pledge',
            resourceId: pledge.id,
          },
          tx,
        );

        if (this.notificationsService && pledge.memberUserId && pledge.memberUserId !== actorUserId) {
          await this.notificationsService.create(
            {
              userId: pledge.memberUserId,
              groupId: context.groupId,
              financialAccountId: accountId,
              type: 'PLEDGE_UPDATED',
              title: 'Pledge Cancelled',
              message: `Your pledge of ${context.currency} ${formatMoneyString(toDecimal(pledge.amount.toString()))} was cancelled.`,
              metadata: { pledgeId: pledge.id },
            },
            tx,
          );
        }

        return updated;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async listContributions(accountId: string, actorUserId: string, context: ActiveAccountContext) {
    const account = await this.prisma.financialAccount.findUnique({
      where: { id: accountId },
      select: { contributionVisibility: true },
    });
    if (!account) {
      throw new NotFoundException('Financial account not found.');
    }

    const canSeeAll =
      account.contributionVisibility === ContributionVisibility.TRANSPARENT ||
      context.permissions.includes('VIEW_MEMBER_CONTRIBUTIONS');

    return this.prisma.contribution.findMany({
      where: {
        financialAccountId: accountId,
        ...(canSeeAll ? {} : { contributorUserId: actorUserId }),
      },
      include: {
        contributor: { select: { id: true, fullName: true, email: true } },
        recordedBy: { select: { id: true, fullName: true } },
        pledge: { select: { id: true, pledgerName: true, amount: true, status: true } },
        transaction: { select: { id: true, transactionNumber: true, status: true } },
      },
      orderBy: [{ transactionDate: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async recordContribution(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: RecordContributionDto,
  ) {
    this.ensureAccountActive(context);
    if (context.accountType !== AccountType.FUNDRAISING) {
      throw new BadRequestException('Contributions are only supported on FUNDRAISING accounts.');
    }

    const amount = this.parsePositiveMoney(dto.amount, 'Contribution amount');
    const contributorType = dto.contributorType ?? ContributorType.MEMBER;
    const contributorUserId =
      contributorType === ContributorType.MEMBER ? (dto.contributorUserId ?? actorUserId) : null;

    let contributorName = dto.contributorName?.trim() || null;
    if (contributorUserId && !contributorName) {
      const user = await this.prisma.user.findUnique({
        where: { id: contributorUserId },
        select: { fullName: true },
      });
      contributorName = user?.fullName ?? null;
    }

    const assetCode = this.ledgerService.getAssetCodeForPaymentMethod(dto.paymentMethod);

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        const { idempotencyKey: _ignoredKey, ...payloadForHash } = dto;
        return this.idempotency.executeInTx(tx, {
          financialAccountId: accountId,
          scope: 'FUNDRAISING_CONTRIBUTION',
          idempotencyKey: dto.idempotencyKey,
          payload: payloadForHash,
          operation: async () => {
            let pledge = null;
            if (dto.pledgeId) {
              pledge = await tx.pledge.findFirst({
                where: { id: dto.pledgeId, financialAccountId: accountId },
              });
              if (!pledge) {
                throw new NotFoundException('Linked pledge not found in this financial account.');
              }
              if (pledge.status === PledgeStatus.CANCELLED) {
                throw new BadRequestException(
                  'Cannot record a contribution against a cancelled pledge.',
                );
              }
            }

            let allocatedToPledge = new Decimal(0);
            let unallocatedAmount = amount;
            if (pledge) {
              const pledgeAmount = toDecimal(pledge.amount.toString());
              const currentFulfilled = toDecimal(pledge.fulfilledAmount.toString());
              const outstanding = Decimal.max(new Decimal(0), pledgeAmount.minus(currentFulfilled));
              allocatedToPledge = Decimal.min(amount, outstanding);
              unallocatedAmount = amount.minus(allocatedToPledge);
            }

            const ledgerTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
              financialAccountId: accountId,
              groupId: context.groupId,
              currency: context.currency,
              actorUserId,
              category: pledge
                ? TransactionCategory.PLEDGE_FULFILMENT
                : TransactionCategory.CONTRIBUTION,
              amount,
              description:
                dto.notes?.trim() ||
                `Fundraising contribution${contributorName ? ` from ${contributorName}` : ''}`,
              transactionDate: new Date(dto.transactionDate),
              paymentMethod: dto.paymentMethod,
              externalReference: dto.paymentReference,
              idempotencyKey: dto.idempotencyKey,
              lines: [
                {
                  ledgerCode: assetCode,
                  debitAmount: amount,
                  creditAmount: new Decimal(0),
                  memo: `Contribution receipt (${dto.paymentMethod})`,
                },
                {
                  ledgerCode: '4000',
                  debitAmount: new Decimal(0),
                  creditAmount: amount,
                  memo: 'Fundraising contribution income',
                },
              ],
            });

            const contribution = await tx.contribution.create({
              data: {
                financialAccountId: accountId,
                pledgeId: pledge?.id ?? null,
                transactionId: ledgerTx.id,
                contributorUserId,
                contributorType,
                contributorName,
                amount: new Prisma.Decimal(amount.toFixed(4)),
                allocatedToPledgeAmount: new Prisma.Decimal(allocatedToPledge.toFixed(4)),
                unallocatedAmount: new Prisma.Decimal(unallocatedAmount.toFixed(4)),
                currency: context.currency,
                paymentMethod: dto.paymentMethod,
                paymentReference: dto.paymentReference?.trim() || null,
                transactionDate: new Date(dto.transactionDate),
                recordedById: actorUserId,
                verificationStatus: VerificationStatus.RECORDED,
                notes: dto.notes?.trim() || null,
              },
              include: {
                contributor: { select: { id: true, fullName: true, email: true } },
                transaction: { select: { id: true, transactionNumber: true, status: true } },
                pledge: { select: { id: true, amount: true, fulfilledAmount: true, status: true } },
              },
            });

            if (pledge) {
              const pledgeAmount = toDecimal(pledge.amount.toString());
              const newFulfilled = toDecimal(pledge.fulfilledAmount.toString()).plus(
                allocatedToPledge,
              );
              const nextStatus = newFulfilled.greaterThanOrEqualTo(pledgeAmount)
                ? PledgeStatus.FULFILLED
                : newFulfilled.greaterThan(0)
                  ? PledgeStatus.PARTIALLY_FULFILLED
                  : PledgeStatus.PENDING;

              await tx.pledge.update({
                where: { id: pledge.id },
                data: {
                  fulfilledAmount: new Prisma.Decimal(newFulfilled.toFixed(4)),
                  status: nextStatus,
                },
              });
            }

            await this.auditService.log(
              {
                actorUserId,
                groupId: context.groupId,
                financialAccountId: accountId,
                action: 'CONTRIBUTION_RECORDED',
                resourceType: 'Contribution',
                resourceId: contribution.id,
                newValues: {
                  amount: formatMoneyString(amount),
                  allocatedToPledgeAmount: formatMoneyString(allocatedToPledge),
                  unallocatedAmount: formatMoneyString(unallocatedAmount),
                  pledgeId: pledge?.id ?? null,
                  transactionId: ledgerTx.id,
                },
              },
              tx,
            );

            if (this.notificationsService) {
              const acctMeta = await tx.financialAccount.findUnique({
                where: { id: accountId },
                select: { name: true, contributionVisibility: true },
              });
              const isPrivate =
                acctMeta?.contributionVisibility === ContributionVisibility.PRIVATE;
              const accountLabel = acctMeta?.name ?? 'Fundraising Account';

              if (contributorUserId && contributorUserId !== actorUserId) {
                await this.notificationsService.create(
                  {
                    userId: contributorUserId,
                    groupId: context.groupId,
                    financialAccountId: accountId,
                    type: 'CONTRIBUTION_RECORDED',
                    title: `Contribution Recorded: ${accountLabel}`,
                    message: `Your contribution of ${context.currency} ${formatMoneyString(amount)} was recorded.`,
                  },
                  tx,
                );
              }

              await this.notificationsService.notifyAccountMembers(
                accountId,
                {
                  groupId: context.groupId,
                  excludeUserId: actorUserId,
                  requiredPermission: isPrivate ? 'VIEW_MEMBER_CONTRIBUTIONS' : 'VIEW_SUMMARY',
                  type: 'CONTRIBUTION_RECORDED',
                  title: `New Contribution: ${accountLabel}`,
                  message: isPrivate
                    ? `A new contribution was recorded in ${accountLabel}.`
                    : `${contributorName ?? 'A contributor'} contributed ${context.currency} ${formatMoneyString(amount)} to ${accountLabel}.`,
                },
                tx,
              );
            }

            return contribution;
          },
        });
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async reverseContribution(
    accountId: string,
    contributionId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: ReverseContributionDto,
  ) {
    this.ensureAccountActive(context);

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        const contribution = await tx.contribution.findFirst({
          where: { id: contributionId, financialAccountId: accountId },
        });
        if (!contribution) {
          throw new NotFoundException('Contribution not found.');
        }
        if (contribution.verificationStatus === VerificationStatus.REVERSED) {
          throw new ConflictException('Contribution has already been reversed.');
        }
        if (!contribution.transactionId) {
          throw new BadRequestException('Contribution has no linked ledger transaction.');
        }

        const reversalTx = await this.ledgerService.reverseTransactionInTx(
          tx,
          accountId,
          contribution.transactionId,
          actorUserId,
          context.groupId,
          dto.reason,
        );

        const updated = await tx.contribution.findUnique({
          where: { id: contribution.id },
        });

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'CONTRIBUTION_REVERSED',
            resourceType: 'Contribution',
            resourceId: contribution.id,
            newValues: {
              reason: dto.reason.trim(),
              reversalTransactionId: reversalTx?.id ?? null,
            },
          },
          tx,
        );

        return updated ?? { ...contribution, verificationStatus: VerificationStatus.REVERSED };
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  private ensureAccountActive(context: ActiveAccountContext) {
    if (context.accountStatus !== AccountStatus.ACTIVE) {
      throw new BadRequestException(
        `Operation not permitted on account with status ${context.accountStatus}.`,
      );
    }
  }

  private parsePositiveMoney(raw: string, label: string): Decimal {
    const val = toDecimal(raw.trim());
    if (!val.isFinite() || !val.greaterThan(0)) {
      throw new BadRequestException(`${label} must be greater than zero.`);
    }
    return val;
  }
}
