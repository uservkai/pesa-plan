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
  ApprovableEntityType,
  ApprovalDecisionType,
  ApprovalRequestStatus,
  ExpenseStatus,
  Prisma,
  TransactionCategory,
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
  CreateExpenseDto,
  DecideExpenseDto,
  PayExpenseDto,
  UpsertExpenseApprovalRuleDto,
} from './dto/expenses.dto';

@Injectable()
export class ExpensesService {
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

  async getApprovalRule(accountId: string) {
    const [rule, config] = await Promise.all([
      this.prisma.approvalRule.findUnique({
        where: {
          financialAccountId_entityType: {
            financialAccountId: accountId,
            entityType: ApprovableEntityType.EXPENSE,
          },
        },
      }),
      this.prisma.accountConfiguration.findUnique({
        where: { financialAccountId: accountId },
      }),
    ]);

    return {
      requiredApprovals: rule?.requiredApprovals ?? config?.minExpenseApprovers ?? 1,
      allowSelfApproval: rule?.allowSelfApproval ?? config?.allowSelfApproval ?? false,
    };
  }

  async upsertApprovalRule(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: UpsertExpenseApprovalRuleDto,
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        const rule = await tx.approvalRule.upsert({
          where: {
            financialAccountId_entityType: {
              financialAccountId: accountId,
              entityType: ApprovableEntityType.EXPENSE,
            },
          },
          update: {
            requiredApprovals: dto.requiredApprovals,
            allowSelfApproval: dto.allowSelfApproval,
            isActive: true,
          },
          create: {
            financialAccountId: accountId,
            entityType: ApprovableEntityType.EXPENSE,
            requiredApprovals: dto.requiredApprovals,
            allowSelfApproval: dto.allowSelfApproval,
            isActive: true,
          },
        });

        await tx.accountConfiguration.updateMany({
          where: { financialAccountId: accountId },
          data: {
            minExpenseApprovers: dto.requiredApprovals,
            allowSelfApproval: dto.allowSelfApproval,
          },
        });

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'EXPENSE_APPROVAL_RULE_UPDATED',
            resourceType: 'ApprovalRule',
            resourceId: rule.id,
            newValues: {
              requiredApprovals: dto.requiredApprovals,
              allowSelfApproval: dto.allowSelfApproval,
            },
          },
          tx,
        );

        return rule;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async listExpenses(accountId: string) {
    const [expenses, approvalRequests] = await Promise.all([
      this.prisma.expense.findMany({
        where: { financialAccountId: accountId },
        include: {
          submittedBy: { select: { id: true, fullName: true, email: true } },
          paidBy: { select: { id: true, fullName: true, email: true } },
          paymentTransaction: { select: { id: true, transactionNumber: true, status: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.approvalRequest.findMany({
        where: {
          financialAccountId: accountId,
          entityType: ApprovableEntityType.EXPENSE,
        },
        include: {
          decisions: {
            include: { decidedBy: { select: { id: true, fullName: true, email: true } } },
            orderBy: { decidedAt: 'asc' },
          },
        },
      }),
    ]);

    const reqByExpenseId = new Map(approvalRequests.map((r) => [r.entityId, r]));
    return expenses.map((e) => ({
      ...e,
      approvalRequest: reqByExpenseId.get(e.id) ?? null,
    }));
  }

  async createExpense(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: CreateExpenseDto,
  ) {
    this.ensureAccountActive(context);
    const amount = this.parsePositiveMoney(dto.amount, 'Expense amount');
    const rule = await this.getApprovalRule(accountId);

    return this.prisma.$transaction(
      async (tx) => {
        if (dto.idempotencyKey) {
          await this.ledgerService.acquireAccountLock(tx, accountId);
        }
        const { idempotencyKey: _ignoredKey, ...payloadForHash } = dto;
        return this.idempotency.executeInTx(tx, {
          financialAccountId: accountId,
          scope: 'EXPENSE_CREATE',
          idempotencyKey: dto.idempotencyKey,
          payload: payloadForHash,
          operation: async () => {
            const expense = await tx.expense.create({
              data: {
                financialAccountId: accountId,
                title: dto.title.trim(),
                description: dto.description.trim(),
                category: dto.category.trim(),
                payee: dto.payee.trim(),
                amount: new Prisma.Decimal(amount.toFixed(4)),
                currency: context.currency,
                paymentMethod: dto.paymentMethod ?? null,
                requestedPaymentDate: dto.requestedPaymentDate
                  ? new Date(dto.requestedPaymentDate)
                  : null,
                status: ExpenseStatus.PENDING_APPROVAL,
                submittedById: actorUserId,
              },
              include: {
                submittedBy: { select: { id: true, fullName: true, email: true } },
              },
            });

            const approvalRequest = await tx.approvalRequest.create({
              data: {
                financialAccountId: accountId,
                entityType: ApprovableEntityType.EXPENSE,
                entityId: expense.id,
                requiredApprovals: rule.requiredApprovals,
                status: ApprovalRequestStatus.PENDING,
                requestedById: actorUserId,
              },
              include: { decisions: true },
            });

            await this.auditService.log(
              {
                actorUserId,
                groupId: context.groupId,
                financialAccountId: accountId,
                action: 'EXPENSE_SUBMITTED',
                resourceType: 'Expense',
                resourceId: expense.id,
                newValues: {
                  title: expense.title,
                  payee: expense.payee,
                  amount: formatMoneyString(amount),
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
                  requiredPermission: 'APPROVE_EXPENSE',
                  type: 'EXPENSE_SUBMITTED',
                  title: `Expense Submitted: ${expense.title}`,
                  message: `${expense.submittedBy.fullName} submitted an expense of ${context.currency} ${formatMoneyString(amount)} for ${expense.payee}.`,
                  metadata: { expenseId: expense.id },
                },
                tx,
              );
            }

            return { ...expense, approvalRequest };
          },
        });
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async decideExpense(
    accountId: string,
    expenseId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: DecideExpenseDto,
  ) {
    this.ensureAccountActive(context);

    const rule = await this.getApprovalRule(accountId);

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        const expense = await tx.expense.findFirst({
          where: { id: expenseId, financialAccountId: accountId },
        });
        if (!expense) {
          throw new NotFoundException('Expense not found.');
        }
        if (
          expense.status !== ExpenseStatus.PENDING_APPROVAL &&
          expense.status !== ExpenseStatus.SUBMITTED
        ) {
          throw new BadRequestException(
            `Expense cannot be decided in status ${expense.status}.`,
          );
        }

        if (expense.submittedById === actorUserId && !rule.allowSelfApproval) {
          throw new ForbiddenException(
            'Self-approval is disabled: expense submitters cannot approve their own expense.',
          );
        }

        const approvalRequest = await tx.approvalRequest.findFirst({
          where: {
            financialAccountId: accountId,
            entityType: ApprovableEntityType.EXPENSE,
            entityId: expense.id,
            status: ApprovalRequestStatus.PENDING,
          },
          include: { decisions: true },
        });
        if (!approvalRequest) {
          throw new BadRequestException('No pending approval request found for this expense.');
        }

        if (approvalRequest.decisions.some((d) => d.decidedById === actorUserId)) {
          throw new ConflictException('You have already recorded a decision for this expense.');
        }

        await tx.approvalDecision.create({
          data: {
            approvalRequestId: approvalRequest.id,
            decidedById: actorUserId,
            decision: dto.decision,
            comment: dto.comment?.trim() || null,
          },
        });

        let nextExpenseStatus: ExpenseStatus = expense.status;
        if (dto.decision === ApprovalDecisionType.REJECTED) {
          nextExpenseStatus = ExpenseStatus.REJECTED;
          await tx.approvalRequest.update({
            where: { id: approvalRequest.id },
            data: { status: ApprovalRequestStatus.REJECTED },
          });
        } else {
          const approvedCount =
            approvalRequest.decisions.filter((d) => d.decision === ApprovalDecisionType.APPROVED)
              .length + 1;
          if (approvedCount >= approvalRequest.requiredApprovals) {
            nextExpenseStatus = ExpenseStatus.APPROVED;
            await tx.approvalRequest.update({
              where: { id: approvalRequest.id },
              data: { status: ApprovalRequestStatus.APPROVED },
            });
          }
        }

        const updatedExpense = await tx.expense.update({
          where: { id: expense.id },
          data: { status: nextExpenseStatus },
          include: {
            submittedBy: { select: { id: true, fullName: true, email: true } },
            paidBy: { select: { id: true, fullName: true, email: true } },
          },
        });

        const updatedRequest = await tx.approvalRequest.findUnique({
          where: { id: approvalRequest.id },
          include: {
            decisions: {
              include: { decidedBy: { select: { id: true, fullName: true, email: true } } },
            },
          },
        });

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action:
              dto.decision === ApprovalDecisionType.APPROVED
                ? 'EXPENSE_APPROVAL_RECORDED'
                : 'EXPENSE_REJECTED',
            resourceType: 'Expense',
            resourceId: expense.id,
            previousValues: { status: expense.status },
            newValues: { status: nextExpenseStatus, decision: dto.decision },
          },
          tx,
        );

        if (this.notificationsService && expense.submittedById !== actorUserId) {
          await this.notificationsService.create(
            {
              userId: expense.submittedById,
              groupId: context.groupId,
              financialAccountId: accountId,
              type:
                dto.decision === ApprovalDecisionType.APPROVED
                  ? 'EXPENSE_APPROVED'
                  : 'EXPENSE_REJECTED',
              title:
                dto.decision === ApprovalDecisionType.APPROVED
                  ? `Expense ${nextExpenseStatus === ExpenseStatus.APPROVED ? 'Approved' : 'Approval Recorded'}: ${expense.title}`
                  : `Expense Rejected: ${expense.title}`,
              message:
                dto.decision === ApprovalDecisionType.APPROVED
                  ? `Your expense "${expense.title}" received an approval${nextExpenseStatus === ExpenseStatus.APPROVED ? ' and is ready for payment' : ''}.`
                  : `Your expense "${expense.title}" was rejected.${dto.comment ? ` Note: ${dto.comment.trim()}` : ''}`,
              metadata: { expenseId: expense.id, status: nextExpenseStatus },
            },
            tx,
          );
        }

        return { ...updatedExpense, approvalRequest: updatedRequest };
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async payExpense(
    accountId: string,
    expenseId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: PayExpenseDto,
  ) {
    this.ensureAccountActive(context);

    const assetCode = this.ledgerService.getAssetCodeForPaymentMethod(dto.paymentMethod);
    const paidAt = dto.paidAt ? new Date(dto.paidAt) : new Date();

    return this.prisma.$transaction(
      async (tx) => {
        await this.ledgerService.acquireAccountLock(tx, accountId);

        const { idempotencyKey: _ignoredKey, ...payloadForHash } = dto;
        return this.idempotency.executeInTx(tx, {
          financialAccountId: accountId,
          scope: `EXPENSE_PAY:${expenseId}`,
          idempotencyKey: dto.idempotencyKey,
          payload: payloadForHash,
          operation: async () => {
            const expense = await tx.expense.findFirst({
              where: { id: expenseId, financialAccountId: accountId },
              include: { welfareRequest: { select: { id: true } } },
            });
            if (!expense) {
              throw new NotFoundException('Expense not found.');
            }
            if (expense.welfareRequest) {
              throw new BadRequestException(
                'Welfare-linked expenses must be disbursed through the Welfare disbursement workflow.',
              );
            }
            if (expense.status === ExpenseStatus.PAID || expense.paymentTransactionId) {
              throw new ConflictException('Expense has already been paid.');
            }
            if (expense.status !== ExpenseStatus.APPROVED) {
              throw new BadRequestException(
                `Only APPROVED expenses can be paid (current status: ${expense.status}).`,
              );
            }

            const amount = toDecimal(expense.amount.toString());

            const ledgerTx = await this.ledgerService.postAutomatedTransactionInTx(tx, {
              financialAccountId: accountId,
              groupId: context.groupId,
              currency: context.currency,
              actorUserId,
              category: TransactionCategory.EXPENSE,
              amount,
              description: `Expense disbursement: ${expense.title} (Payee: ${expense.payee})`,
              transactionDate: paidAt,
              paymentMethod: dto.paymentMethod,
              externalReference: dto.paymentReference,
              idempotencyKey: dto.idempotencyKey,
              lines: [
                {
                  ledgerCode: '5000',
                  debitAmount: amount,
                  creditAmount: new Decimal(0),
                  memo: `${expense.category}: ${expense.title}`,
                },
                {
                  ledgerCode: assetCode,
                  debitAmount: new Decimal(0),
                  creditAmount: amount,
                  memo: `Disbursement to ${expense.payee} (${dto.paymentReference.trim()})`,
                },
              ],
            });

            const updated = await tx.expense.update({
              where: { id: expense.id },
              data: {
                status: ExpenseStatus.PAID,
                paymentMethod: dto.paymentMethod,
                paymentReference: dto.paymentReference.trim(),
                paidById: actorUserId,
                paidAt,
                paymentTransactionId: ledgerTx.id,
              },
              include: {
                submittedBy: { select: { id: true, fullName: true, email: true } },
                paidBy: { select: { id: true, fullName: true, email: true } },
                paymentTransaction: { select: { id: true, transactionNumber: true, status: true } },
              },
            });

            await this.auditService.log(
              {
                actorUserId,
                groupId: context.groupId,
                financialAccountId: accountId,
                action: 'EXPENSE_PAID',
                resourceType: 'Expense',
                resourceId: expense.id,
                previousValues: { status: ExpenseStatus.APPROVED },
                newValues: {
                  status: ExpenseStatus.PAID,
                  paymentReference: dto.paymentReference.trim(),
                  paymentTransactionId: ledgerTx.id,
                },
              },
              tx,
            );

            if (this.notificationsService && expense.submittedById !== actorUserId) {
              await this.notificationsService.create(
                {
                  userId: expense.submittedById,
                  groupId: context.groupId,
                  financialAccountId: accountId,
                  type: 'EXPENSE_PAID',
                  title: `Expense Paid: ${expense.title}`,
                  message: `Your approved expense "${expense.title}" (${context.currency} ${formatMoneyString(amount)}) has been disbursed.`,
                  metadata: { expenseId: expense.id, transactionId: ledgerTx.id },
                },
                tx,
              );
            }

            return updated;
          },
        });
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
