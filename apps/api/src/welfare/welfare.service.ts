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
  ExpenseStatus,
  Prisma,
  TransactionCategory,
  TransactionStatus,
  WelfareRequestStatus,
} from '@prisma/client';
import Decimal from 'decimal.js';
import { AuditService } from '../audit/audit.service';
import { IdempotencyService } from '../common/idempotency/idempotency.service';
import { formatMoneyString, toDecimal } from '../common/money/money.util';
import { LedgerService } from '../ledger/ledger.service';
import { PrismaService } from '../prisma/prisma.service';
import { ActiveAccountContext } from '../rbac/rbac.service';
import {
  CreateWelfareRequestDto,
  DisburseWelfareRequestDto,
  RecordWelfareContributionDto,
  ReviewWelfareRequestDto,
  UpsertWelfareConfigurationDto,
} from './dto/welfare.dto';

export interface WelfareRulesConfig {
  minContributionTotal: string;
  maxAssistanceAmount: string | null;
  waitingPeriodDays: number;
  allowSelfApproval: boolean;
}

const DEFAULT_WELFARE_RULES: WelfareRulesConfig = {
  minContributionTotal: '0.00',
  maxAssistanceAmount: null,
  waitingPeriodDays: 0,
  allowSelfApproval: false,
};

@Injectable()
export class WelfareService {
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

  async getWelfareSummary(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
  ) {
    const [acctConfig, contributions, requests, ledgerSummary] = await Promise.all([
      this.prisma.accountConfiguration.findUnique({ where: { financialAccountId: accountId } }),
      this.prisma.financialTransaction.findMany({
        where: {
          financialAccountId: accountId,
          status: TransactionStatus.POSTED,
          references: { some: { provider: 'WELFARE_CONTRIBUTION' } },
        },
        include: {
          references: { where: { provider: 'WELFARE_CONTRIBUTION' } },
        },
        orderBy: { transactionDate: 'desc' },
      }),
      this.prisma.welfareRequest.findMany({
        where: { financialAccountId: accountId },
        include: {
          beneficiary: { select: { id: true, fullName: true, email: true } },
          submittedBy: { select: { id: true, fullName: true } },
          expense: {
            select: {
              id: true,
              status: true,
              paymentReference: true,
              paidAt: true,
              paymentTransactionId: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.ledgerService.getAccountLedgerSummary(accountId),
    ]);

    const rules = this.extractWelfareRules(acctConfig?.customRules, acctConfig?.allowSelfApproval);

    let totalContributed = new Decimal(0);
    let myContributed = new Decimal(0);
    for (const tx of contributions) {
      const amt = toDecimal(tx.amount.toString());
      totalContributed = totalContributed.plus(amt);
      if (tx.references.some((r) => r.referenceCode === actorUserId)) {
        myContributed = myContributed.plus(amt);
      }
    }

    let totalApproved = new Decimal(0);
    let totalDisbursed = new Decimal(0);
    for (const req of requests) {
      if (
        (req.status === WelfareRequestStatus.APPROVED ||
          req.status === WelfareRequestStatus.PAID) &&
        req.approvedAmount
      ) {
        const amt = toDecimal(req.approvedAmount.toString());
        totalApproved = totalApproved.plus(amt);
        if (req.status === WelfareRequestStatus.PAID) {
          totalDisbursed = totalDisbursed.plus(amt);
        }
      }
    }

    const canSeeAllRequests =
      context.permissions.includes('APPROVE_EXPENSE') ||
      context.permissions.includes('MANAGE_TRANSACTIONS') ||
      context.permissions.includes('VIEW_MEMBER_CONTRIBUTIONS');

    return {
      financialAccountId: accountId,
      currency: context.currency,
      rules,
      totalContributed: formatMoneyString(totalContributed),
      myContributed: formatMoneyString(myContributed),
      totalApproved: formatMoneyString(totalApproved),
      totalDisbursed: formatMoneyString(totalDisbursed),
      recordedBalance: ledgerSummary.recordedBalance,
      requests: canSeeAllRequests
        ? requests
        : requests.filter(
            (r) => r.beneficiaryUserId === actorUserId || r.submittedById === actorUserId,
          ),
    };
  }

  async upsertConfiguration(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: UpsertWelfareConfigurationDto,
  ) {
    if (context.accountType !== AccountType.WELFARE_EMERGENCY) {
      throw new BadRequestException(
        'Welfare configuration is only supported on WELFARE_EMERGENCY accounts.',
      );
    }

    const existing = await this.prisma.accountConfiguration.findUnique({
      where: { financialAccountId: accountId },
    });
    const currentRules = this.extractWelfareRules(existing?.customRules, existing?.allowSelfApproval);

    const nextRules: WelfareRulesConfig = {
      minContributionTotal:
        dto.minContributionTotal !== undefined
          ? formatMoneyString(dto.minContributionTotal.trim())
          : currentRules.minContributionTotal,
      maxAssistanceAmount:
        dto.maxAssistanceAmount !== undefined
          ? dto.maxAssistanceAmount
            ? formatMoneyString(dto.maxAssistanceAmount.trim())
            : null
          : currentRules.maxAssistanceAmount,
      waitingPeriodDays: dto.waitingPeriodDays ?? currentRules.waitingPeriodDays,
      allowSelfApproval: dto.allowSelfApproval ?? currentRules.allowSelfApproval,
    };

    return this.prisma.$transaction(
      async (tx) => {
        const updated = await tx.accountConfiguration.upsert({
          where: { financialAccountId: accountId },
          update: {
            allowSelfApproval: nextRules.allowSelfApproval,
            customRules: nextRules as unknown as Prisma.InputJsonValue,
          },
          create: {
            financialAccountId: accountId,
            allowSelfApproval: nextRules.allowSelfApproval,
            customRules: nextRules as unknown as Prisma.InputJsonValue,
          },
        });

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'WELFARE_CONFIGURATION_UPDATED',
            resourceType: 'AccountConfiguration',
            resourceId: updated.id,
            newValues: nextRules as unknown as Prisma.InputJsonValue,
          },
          tx,
        );

        return nextRules;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async recordContribution(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: RecordWelfareContributionDto,
  ) {
    this.ensureActiveWelfareAccount(context);
    const targetUserId = dto.userId ?? actorUserId;
    const amount = this.parsePositiveDecimal(dto.amount, 'Welfare contribution amount');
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
          scope: 'WELFARE_CONTRIBUTION',
          idempotencyKey: dto.idempotencyKey,
          payload: payloadForHash,
          operation: async () => {
            const ledgerTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
              financialAccountId: accountId,
              groupId: context.groupId,
              currency: context.currency,
              actorUserId,
              category: TransactionCategory.CONTRIBUTION,
              amount,
              description: dto.notes?.trim() || 'Welfare fund member contribution',
              transactionDate: txDate,
              paymentMethod: dto.paymentMethod,
              externalReference: dto.paymentReference,
              idempotencyKey: dto.idempotencyKey,
              lines: [
                {
                  ledgerCode: assetCode,
                  debitAmount: amount,
                  creditAmount: new Decimal(0),
                  memo: `Welfare contribution (${dto.paymentMethod})`,
                },
                {
                  ledgerCode: '4000',
                  debitAmount: new Decimal(0),
                  creditAmount: amount,
                  memo: 'Welfare fund contribution income',
                },
              ],
              referenceTag: {
                provider: 'WELFARE_CONTRIBUTION',
                referenceCode: targetUserId,
                rawPayload: { userId: targetUserId, notes: dto.notes?.trim() ?? null },
              },
            });

            await this.auditService.log(
              {
                actorUserId,
                groupId: context.groupId,
                financialAccountId: accountId,
                action: 'WELFARE_CONTRIBUTION_RECORDED',
                resourceType: 'FinancialTransaction',
                resourceId: ledgerTx.id,
                newValues: { userId: targetUserId, amount: formatMoneyString(amount) },
              },
              tx,
            );

            return ledgerTx;
          },
        });
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async createRequest(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: CreateWelfareRequestDto,
  ) {
    this.ensureActiveWelfareAccount(context);
    const beneficiaryUserId = dto.beneficiaryUserId ?? actorUserId;
    const requestedAmount = this.parsePositiveDecimal(dto.requestedAmount, 'requestedAmount');

    const [acctConfig, membership, memberContributions] = await Promise.all([
      this.prisma.accountConfiguration.findUnique({ where: { financialAccountId: accountId } }),
      this.prisma.accountMembership.findUnique({
        where: { financialAccountId_userId: { financialAccountId: accountId, userId: beneficiaryUserId } },
      }),
      this.prisma.financialTransaction.findMany({
        where: {
          financialAccountId: accountId,
          status: TransactionStatus.POSTED,
          references: {
            some: {
              provider: 'WELFARE_CONTRIBUTION',
              referenceCode: beneficiaryUserId,
            },
          },
        },
        select: { amount: true },
      }),
    ]);

    if (!membership || membership.status !== 'ACTIVE') {
      throw new BadRequestException('Beneficiary must be an active member of this welfare account.');
    }

    const rules = this.extractWelfareRules(acctConfig?.customRules, acctConfig?.allowSelfApproval);

    if (rules.maxAssistanceAmount !== null) {
      const maxAmt = toDecimal(rules.maxAssistanceAmount);
      if (requestedAmount.greaterThan(maxAmt)) {
        throw new BadRequestException(
          `Requested amount (${formatMoneyString(requestedAmount)}) exceeds maximum welfare limit (${formatMoneyString(maxAmt)}).`,
        );
      }
    }

    const minContrib = toDecimal(rules.minContributionTotal);
    if (minContrib.greaterThan(0)) {
      const totalMemberContrib = memberContributions.reduce(
        (acc, t) => acc.plus(toDecimal(t.amount.toString())),
        new Decimal(0),
      );
      if (totalMemberContrib.lessThan(minContrib)) {
        throw new BadRequestException(
          `Eligibility check failed: minimum contribution of ${formatMoneyString(minContrib)} required (current: ${formatMoneyString(totalMemberContrib)}).`,
        );
      }
    }

    if (rules.waitingPeriodDays > 0) {
      const ageDays = Math.floor(
        (Date.now() - membership.createdAt.getTime()) / (1000 * 60 * 60 * 24),
      );
      if (ageDays < rules.waitingPeriodDays) {
        throw new BadRequestException(
          `Eligibility check failed: ${rules.waitingPeriodDays}-day waiting period not yet met.`,
        );
      }
    }

    return this.prisma.$transaction(
      async (tx) => {
        const req = await tx.welfareRequest.create({
          data: {
            financialAccountId: accountId,
            beneficiaryUserId,
            title: dto.title.trim(),
            description: dto.description.trim(),
            requestedAmount: new Prisma.Decimal(requestedAmount.toFixed(4)),
            status: WelfareRequestStatus.PENDING_APPROVAL,
            submittedById: actorUserId,
          },
          include: {
            beneficiary: { select: { id: true, fullName: true, email: true } },
            submittedBy: { select: { id: true, fullName: true } },
          },
        });

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'WELFARE_REQUEST_SUBMITTED',
            resourceType: 'WelfareRequest',
            resourceId: req.id,
            newValues: {
              beneficiaryUserId,
              requestedAmount: formatMoneyString(requestedAmount),
            },
          },
          tx,
        );

        return req;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async reviewRequest(
    accountId: string,
    requestId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: ReviewWelfareRequestDto,
  ) {
    this.ensureActiveWelfareAccount(context);
    const acctConfig = await this.prisma.accountConfiguration.findUnique({
      where: { financialAccountId: accountId },
    });
    const rules = this.extractWelfareRules(acctConfig?.customRules, acctConfig?.allowSelfApproval);

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        const req = await tx.welfareRequest.findFirst({
          where: { id: requestId, financialAccountId: accountId },
          include: { beneficiary: { select: { fullName: true } } },
        });
        if (!req) {
          throw new NotFoundException('Welfare request not found.');
        }
        if (req.status !== WelfareRequestStatus.PENDING_APPROVAL) {
          throw new BadRequestException(`Cannot review welfare request in status ${req.status}.`);
        }

        if (
          (req.submittedById === actorUserId || req.beneficiaryUserId === actorUserId) &&
          !rules.allowSelfApproval
        ) {
          throw new ForbiddenException('Self-approval is disabled for welfare requests.');
        }

        const approvedAmount = dto.approvedAmount
          ? this.parsePositiveDecimal(dto.approvedAmount, 'approvedAmount')
          : toDecimal(req.requestedAmount.toString());

        if (dto.decision === 'APPROVED' && rules.maxAssistanceAmount !== null) {
          const maxAmt = toDecimal(rules.maxAssistanceAmount);
          if (approvedAmount.greaterThan(maxAmt)) {
            throw new BadRequestException(
              `Approved amount (${formatMoneyString(approvedAmount)}) exceeds maximum welfare limit (${formatMoneyString(maxAmt)}).`,
            );
          }
        }

        let expenseId: string | null = null;
        if (dto.decision === 'APPROVED') {
          const expense = await tx.expense.create({
            data: {
              financialAccountId: accountId,
              title: `Welfare Assistance: ${req.title}`,
              description: req.description,
              category: 'Welfare Assistance',
              payee: req.beneficiary.fullName,
              amount: new Prisma.Decimal(approvedAmount.toFixed(4)),
              currency: context.currency,
              status: ExpenseStatus.APPROVED,
              submittedById: req.submittedById,
            },
          });
          expenseId = expense.id;
        }

        const updated = await tx.welfareRequest.update({
          where: { id: req.id },
          data: {
            status:
              dto.decision === 'APPROVED'
                ? WelfareRequestStatus.APPROVED
                : WelfareRequestStatus.REJECTED,
            approvedAmount:
              dto.decision === 'APPROVED'
                ? new Prisma.Decimal(approvedAmount.toFixed(4))
                : null,
            expenseId,
          },
          include: {
            beneficiary: { select: { id: true, fullName: true, email: true } },
            expense: { select: { id: true, status: true } },
          },
        });

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action:
              dto.decision === 'APPROVED'
                ? 'WELFARE_REQUEST_APPROVED'
                : 'WELFARE_REQUEST_REJECTED',
            resourceType: 'WelfareRequest',
            resourceId: req.id,
            newValues: {
              decision: dto.decision,
              approvedAmount:
                dto.decision === 'APPROVED' ? formatMoneyString(approvedAmount) : null,
            },
          },
          tx,
        );

        return updated;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async disburseRequest(
    accountId: string,
    requestId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: DisburseWelfareRequestDto,
  ) {
    this.ensureActiveWelfareAccount(context);
    const paidAt = dto.paidAt ? new Date(dto.paidAt) : new Date();
    const assetCode = this.ledgerService.getAssetCodeForPaymentMethod(dto.paymentMethod);

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        const { idempotencyKey: _ignoredKey, ...payloadForHash } = dto;
        return this.idempotency.executeInTx(tx, {
          financialAccountId: accountId,
          scope: `WELFARE_DISBURSE:${requestId}`,
          idempotencyKey: dto.idempotencyKey,
          payload: payloadForHash,
          operation: async () => {
            const req = await tx.welfareRequest.findFirst({
              where: { id: requestId, financialAccountId: accountId },
              include: { beneficiary: { select: { fullName: true } }, expense: true },
            });
        if (!req) {
          throw new NotFoundException('Welfare request not found.');
        }
        if (
          req.status === WelfareRequestStatus.PAID ||
          req.expense?.status === ExpenseStatus.PAID ||
          req.expense?.paymentTransactionId
        ) {
          throw new ConflictException('Welfare assistance has already been disbursed.');
        }
        if (req.status !== WelfareRequestStatus.APPROVED || !req.approvedAmount) {
          throw new BadRequestException(
            `Only APPROVED welfare requests can be disbursed (current status: ${req.status}).`,
          );
        }

        const amount = toDecimal(req.approvedAmount.toString());

        const ledgerTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
          financialAccountId: accountId,
          groupId: context.groupId,
          currency: context.currency,
          actorUserId,
          category: TransactionCategory.DISTRIBUTION,
          amount,
          description: `Welfare disbursement: ${req.title} (Beneficiary: ${req.beneficiary.fullName})`,
          transactionDate: paidAt,
          paymentMethod: dto.paymentMethod,
          externalReference: dto.paymentReference,
          idempotencyKey: dto.idempotencyKey,
          lines: [
            {
              ledgerCode: '5100',
              debitAmount: amount,
              creditAmount: new Decimal(0),
              memo: `Welfare payout: ${req.title}`,
            },
            {
              ledgerCode: assetCode,
              debitAmount: new Decimal(0),
              creditAmount: amount,
              memo: `Welfare payout to ${req.beneficiary.fullName} (${dto.paymentReference.trim()})`,
            },
          ],
        });

        if (req.expenseId) {
          await tx.expense.update({
            where: { id: req.expenseId },
            data: {
              status: ExpenseStatus.PAID,
              paymentMethod: dto.paymentMethod,
              paymentReference: dto.paymentReference.trim(),
              paidById: actorUserId,
              paidAt,
              paymentTransactionId: ledgerTx.id,
            },
          });
        }

        const updated = await tx.welfareRequest.update({
          where: { id: req.id },
          data: { status: WelfareRequestStatus.PAID },
          include: {
            beneficiary: { select: { id: true, fullName: true, email: true } },
            expense: {
              select: {
                id: true,
                status: true,
                paymentReference: true,
                paidAt: true,
                paymentTransactionId: true,
              },
            },
          },
        });

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'WELFARE_REQUEST_DISBURSED',
            resourceType: 'WelfareRequest',
            resourceId: req.id,
            newValues: {
              amount: formatMoneyString(amount),
              paymentReference: dto.paymentReference.trim(),
              transactionId: ledgerTx.id,
            },
          },
          tx,
        );

            return updated;
          },
        });
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  private extractWelfareRules(
    raw: unknown,
    allowSelfFallback = false,
  ): WelfareRulesConfig {
    if (!raw || typeof raw !== 'object') {
      return { ...DEFAULT_WELFARE_RULES, allowSelfApproval: allowSelfFallback };
    }
    const obj = raw as Record<string, unknown>;
    return {
      minContributionTotal:
        typeof obj.minContributionTotal === 'string'
          ? obj.minContributionTotal
          : DEFAULT_WELFARE_RULES.minContributionTotal,
      maxAssistanceAmount:
        typeof obj.maxAssistanceAmount === 'string' ? obj.maxAssistanceAmount : null,
      waitingPeriodDays:
        typeof obj.waitingPeriodDays === 'number' ? obj.waitingPeriodDays : 0,
      allowSelfApproval:
        typeof obj.allowSelfApproval === 'boolean' ? obj.allowSelfApproval : allowSelfFallback,
    };
  }

  private ensureActiveWelfareAccount(context: ActiveAccountContext) {
    if (context.accountType !== AccountType.WELFARE_EMERGENCY) {
      throw new BadRequestException(
        'Welfare workflows are only supported on WELFARE_EMERGENCY accounts.',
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
