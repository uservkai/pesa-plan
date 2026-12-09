import crypto from 'node:crypto';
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
  ExpenseStatus,
  LedgerAccountCategory,
  LoanStatus,
  NormalBalance,
  PaymentMethod,
  PledgeStatus,
  Prisma,
  ReconciliationPolicy,
  ReconciliationSessionStatus,
  ShareTransactionType,
  TransactionCategory,
  TransactionStatus,
  VerificationStatus,
  WelfareRequestStatus,
} from '@prisma/client';
import Decimal from 'decimal.js';
import { AuditService } from '../audit/audit.service';
import { IdempotencyService } from '../common/idempotency/idempotency.service';
import { formatMoneyString, sumMoney, toDecimal } from '../common/money/money.util';
import { PrismaService } from '../prisma/prisma.service';
import { ActiveAccountContext, RbacService } from '../rbac/rbac.service';
import {
  CreateLedgerAccountDto,
  CreateTransactionDto,
  JournalLineInputDto,
  PostTransactionDto,
  ReverseTransactionDto,
} from './dto/ledger.dto';

export const DEFAULT_LEDGER_ACCOUNTS: ReadonlyArray<{
  code: string;
  name: string;
  category: LedgerAccountCategory;
  normalBalance: NormalBalance;
}> = [
  { code: '1000', name: 'Cash & Bank', category: LedgerAccountCategory.ASSET, normalBalance: NormalBalance.DEBIT },
  { code: '1100', name: 'M-Pesa / Mobile Money', category: LedgerAccountCategory.ASSET, normalBalance: NormalBalance.DEBIT },
  { code: '1200', name: 'Loans & Advances Receivable', category: LedgerAccountCategory.ASSET, normalBalance: NormalBalance.DEBIT },
  { code: '1210', name: 'Pool Loans Receivable (Inter-Account)', category: LedgerAccountCategory.ASSET, normalBalance: NormalBalance.DEBIT },
  { code: '2000', name: 'Member Savings & Deposits', category: LedgerAccountCategory.LIABILITY, normalBalance: NormalBalance.CREDIT },
  { code: '2100', name: 'Accounts Payable', category: LedgerAccountCategory.LIABILITY, normalBalance: NormalBalance.CREDIT },
  { code: '2200', name: 'Unapplied Member Prepayment Credits', category: LedgerAccountCategory.LIABILITY, normalBalance: NormalBalance.CREDIT },
  { code: '2210', name: 'Due to Funding Pool (Inter-Account)', category: LedgerAccountCategory.LIABILITY, normalBalance: NormalBalance.CREDIT },
  { code: '3000', name: 'Member Share Capital', category: LedgerAccountCategory.EQUITY, normalBalance: NormalBalance.CREDIT },
  { code: '3100', name: 'Member Periodic Investment Capital', category: LedgerAccountCategory.EQUITY, normalBalance: NormalBalance.CREDIT },
  { code: '4000', name: 'Contributions & Income', category: LedgerAccountCategory.INCOME, normalBalance: NormalBalance.CREDIT },
  { code: '4100', name: 'Interest Income', category: LedgerAccountCategory.INCOME, normalBalance: NormalBalance.CREDIT },
  { code: '4200', name: 'Penalty Income Collected', category: LedgerAccountCategory.INCOME, normalBalance: NormalBalance.CREDIT },
  { code: '5000', name: 'Operating Expenses', category: LedgerAccountCategory.EXPENSE, normalBalance: NormalBalance.DEBIT },
  { code: '5100', name: 'Distributions & Welfare Payouts', category: LedgerAccountCategory.EXPENSE, normalBalance: NormalBalance.DEBIT },
];

const PROPOSED_JOURNAL_PROVIDER = 'PROPOSED_JOURNAL';
const ADJUSTMENT_REF_PROVIDER = 'ADJUSTMENT_ORIGINAL_TX';

@Injectable()
export class LedgerService {
  private fallbackIdempotency?: IdempotencyService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly auditService: AuditService,
    @Optional() private readonly idempotencyService?: IdempotencyService,
  ) {}

  private get idempotency(): IdempotencyService {
    return this.idempotencyService ?? (this.fallbackIdempotency ??= new IdempotencyService());
  }

  async seedDefaultChartOfAccounts(
    financialAccountId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await tx.ledgerAccount.createMany({
      data: DEFAULT_LEDGER_ACCOUNTS.map((acct) => ({
        financialAccountId,
        code: acct.code,
        name: acct.name,
        category: acct.category,
        normalBalance: acct.normalBalance,
        isSystem: true,
      })),
      skipDuplicates: true,
    });
  }

  async listLedgerAccounts(financialAccountId: string) {
    return this.prisma.ledgerAccount.findMany({
      where: { financialAccountId },
      orderBy: { code: 'asc' },
    });
  }

  async createLedgerAccount(
    financialAccountId: string,
    actorUserId: string,
    dto: CreateLedgerAccountDto,
  ) {
    const code = dto.code.trim().toUpperCase();
    const existing = await this.prisma.ledgerAccount.findUnique({
      where: { financialAccountId_code: { financialAccountId, code } },
    });
    if (existing) {
      throw new ConflictException(`Ledger account code "${code}" already exists in this account.`);
    }

    return this.prisma.$transaction(async (tx) => {
      const created = await tx.ledgerAccount.create({
        data: {
          financialAccountId,
          code,
          name: dto.name.trim(),
          category: dto.category,
          normalBalance: dto.normalBalance,
          isSystem: false,
        },
      });

      await this.auditService.log(
        {
          actorUserId,
          financialAccountId,
          action: 'LEDGER_ACCOUNT_CREATED',
          resourceType: 'LedgerAccount',
          resourceId: created.id,
          newValues: { code: created.code, name: created.name, category: created.category },
        },
        tx,
      );

      return created;
    });
  }

  async getAccountLedgerSummary(financialAccountId: string) {
    const [ledgerAccounts, aggregates] = await Promise.all([
      this.prisma.ledgerAccount.findMany({
        where: { financialAccountId },
        orderBy: { code: 'asc' },
      }),
      this.prisma.journalLine.groupBy({
        by: ['ledgerAccountId'],
        where: { journalEntry: { financialAccountId } },
        _sum: { debitAmount: true, creditAmount: true },
      }),
    ]);

    const aggByLedgerId = new Map(
      aggregates.map((row) => [
        row.ledgerAccountId,
        {
          debits: toDecimal(row._sum.debitAmount?.toString() ?? '0'),
          credits: toDecimal(row._sum.creditAmount?.toString() ?? '0'),
        },
      ]),
    );

    let totalDebits = new Decimal(0);
    let totalCredits = new Decimal(0);
    let recordedAssetBalance = new Decimal(0);

    const accounts = ledgerAccounts.map((acct) => {
      const agg = aggByLedgerId.get(acct.id) ?? {
        debits: new Decimal(0),
        credits: new Decimal(0),
      };
      totalDebits = totalDebits.plus(agg.debits);
      totalCredits = totalCredits.plus(agg.credits);

      const netBalance =
        acct.normalBalance === NormalBalance.DEBIT
          ? agg.debits.minus(agg.credits)
          : agg.credits.minus(agg.debits);

      if (acct.category === LedgerAccountCategory.ASSET) {
        recordedAssetBalance = recordedAssetBalance.plus(agg.debits.minus(agg.credits));
      }

      return {
        id: acct.id,
        code: acct.code,
        name: acct.name,
        category: acct.category,
        normalBalance: acct.normalBalance,
        isSystem: acct.isSystem,
        totalDebits: formatMoneyString(agg.debits),
        totalCredits: formatMoneyString(agg.credits),
        balance: formatMoneyString(netBalance),
      };
    });

    return {
      financialAccountId,
      recordedBalance: formatMoneyString(recordedAssetBalance),
      totalDebits: formatMoneyString(totalDebits),
      totalCredits: formatMoneyString(totalCredits),
      isBalanced: totalDebits.equals(totalCredits),
      accounts,
    };
  }

  async getRecordedBalancesForAccounts(accountIds: string[]): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    for (const id of accountIds) {
      result.set(id, '0.00');
    }
    if (accountIds.length === 0) {
      return result;
    }

    const assetLedgerAccounts = await this.prisma.ledgerAccount.findMany({
      where: {
        financialAccountId: { in: accountIds },
        category: LedgerAccountCategory.ASSET,
      },
      select: { id: true, financialAccountId: true },
    });

    if (assetLedgerAccounts.length === 0) {
      return result;
    }

    const assetIds = assetLedgerAccounts.map((a) => a.id);
    const ledgerToAccount = new Map(assetLedgerAccounts.map((a) => [a.id, a.financialAccountId]));

    const grouped = await this.prisma.journalLine.groupBy({
      by: ['ledgerAccountId'],
      where: { ledgerAccountId: { in: assetIds } },
      _sum: { debitAmount: true, creditAmount: true },
    });

    const sums = new Map<string, Decimal>();
    for (const row of grouped) {
      const accountId = ledgerToAccount.get(row.ledgerAccountId);
      if (!accountId) continue;
      const debits = toDecimal(row._sum.debitAmount?.toString() ?? '0');
      const credits = toDecimal(row._sum.creditAmount?.toString() ?? '0');
      const prev = sums.get(accountId) ?? new Decimal(0);
      sums.set(accountId, prev.plus(debits.minus(credits)));
    }

    for (const [accountId, bal] of sums.entries()) {
      result.set(accountId, formatMoneyString(bal));
    }

    return result;
  }

  async createTransaction(
    financialAccountId: string,
    actorUserId: string,
    accountContext: ActiveAccountContext,
    dto: CreateTransactionDto,
  ) {
    if (accountContext.accountStatus !== AccountStatus.ACTIVE) {
      throw new BadRequestException(
        `Cannot record transactions on an account with status ${accountContext.accountStatus}.`,
      );
    }

    if (dto.category === TransactionCategory.REVERSAL) {
      throw new BadRequestException(
        'Reversal transactions must be created via the /transactions/:transactionId/reverse endpoint.',
      );
    }

    if (dto.postImmediately && !accountContext.permissions.includes('MANAGE_TRANSACTIONS')) {
      throw new ForbiddenException(
        'Posting a transaction immediately requires MANAGE_TRANSACTIONS permission.',
      );
    }

    const txAmount = this.parsePositiveMoney(dto.amount, 'Transaction amount');
    await this.validateJournalLines(financialAccountId, txAmount, dto.lines);

    if (dto.referenceTransactionId) {
      const refTx = await this.prisma.financialTransaction.findFirst({
        where: { id: dto.referenceTransactionId, financialAccountId },
        select: { id: true },
      });
      if (!refTx) {
        throw new BadRequestException(
          'Referenced original transaction does not exist in this financial account.',
        );
      }
    }

    const txNumber = this.generateCode('TXN');
    const idempotencyKey = dto.idempotencyKey?.trim() || null;

    const createdTxId = await this.prisma.$transaction(
      async (tx) => {
        // Lock the financial account row to serialize concurrent postings
        await tx.$executeRaw`SELECT id FROM "FinancialAccount" WHERE id = ${financialAccountId}::uuid FOR UPDATE`;

        const { idempotencyKey: _ignoredKey, ...payloadForHash } = dto;

        return this.idempotency.executeInTx(tx, {
          financialAccountId,
          scope: 'LEDGER_CREATE_TRANSACTION',
          idempotencyKey,
          payload: payloadForHash,
          operation: async () => {
            if (idempotencyKey) {
              const duplicate = await tx.financialTransaction.findUnique({
                where: {
                  financialAccountId_idempotencyKey: {
                    financialAccountId,
                    idempotencyKey,
                  },
                },
              });
              if (duplicate) {
                throw new ConflictException(
                  `Duplicate transaction prevented (idempotencyKey "${idempotencyKey}" already used).`,
                );
              }
            }

            const now = new Date();
            const isPosted = Boolean(dto.postImmediately);

            const createdTx = await tx.financialTransaction.create({
              data: {
                financialAccountId,
                transactionNumber: txNumber,
                category: dto.category,
                status: isPosted ? TransactionStatus.POSTED : TransactionStatus.DRAFT,
                amount: new Prisma.Decimal(txAmount.toFixed(4)),
                currency: accountContext.currency,
                paymentMethod: dto.paymentMethod ?? null,
                externalReference: dto.externalReference?.trim() || null,
                description: dto.description.trim(),
                transactionDate: new Date(dto.transactionDate),
                recordedById: actorUserId,
                approvedById: isPosted ? actorUserId : null,
                postedAt: isPosted ? now : null,
                idempotencyKey,
              },
            });

            if (dto.referenceTransactionId) {
              await tx.transactionReference.create({
                data: {
                  transactionId: createdTx.id,
                  provider: ADJUSTMENT_REF_PROVIDER,
                  referenceCode: dto.referenceTransactionId,
                },
              });
            }

            if (isPosted) {
              const entry = await this.createJournalEntryForTransaction(
                tx,
                financialAccountId,
                createdTx.id,
                createdTx.description,
                accountContext.currency,
                actorUserId,
                now,
                dto.lines,
              );

              await this.auditService.log(
                {
                  actorUserId,
                  groupId: accountContext.groupId,
                  financialAccountId,
                  action:
                    dto.category === TransactionCategory.ADJUSTMENT
                      ? 'TRANSACTION_ADJUSTMENT_POSTED'
                      : 'TRANSACTION_POSTED',
                  resourceType: 'FinancialTransaction',
                  resourceId: createdTx.id,
                  newValues: {
                    transactionNumber: createdTx.transactionNumber,
                    amount: formatMoneyString(txAmount),
                    entryNumber: entry.entryNumber,
                  },
                },
                tx,
              );
            } else {
              await tx.transactionReference.create({
                data: {
                  transactionId: createdTx.id,
                  provider: PROPOSED_JOURNAL_PROVIDER,
                  referenceCode: txNumber,
                  rawPayload: dto.lines as unknown as Prisma.InputJsonValue,
                },
              });

              await this.auditService.log(
                {
                  actorUserId,
                  groupId: accountContext.groupId,
                  financialAccountId,
                  action: 'TRANSACTION_DRAFT_CREATED',
                  resourceType: 'FinancialTransaction',
                  resourceId: createdTx.id,
                  newValues: {
                    transactionNumber: createdTx.transactionNumber,
                    amount: formatMoneyString(txAmount),
                  },
                },
                tx,
              );
            }

            return createdTx.id;
          },
        });
      },
      { maxWait: 10000, timeout: 20000 },
    );

    return this.loadTransactionDetails(createdTxId);
  }

  async submitTransaction(transactionId: string, actorUserId: string) {
    const existing = await this.prisma.financialTransaction.findUnique({
      where: { id: transactionId },
    });
    if (!existing) {
      throw new NotFoundException('Transaction not found.');
    }

    const accountContext = await this.rbacService.getActiveAccountContext(
      existing.financialAccountId,
      actorUserId,
    );
    if (!accountContext) {
      throw new ForbiddenException('You do not have permission to submit this transaction.');
    }
    const hasRecordPerm = accountContext.permissions.includes('RECORD_TRANSACTION');
    const hasEditOwnPerm = accountContext.permissions.includes('EDIT_OWN_UNPOSTED_TRANSACTION');
    if (!hasRecordPerm && (!hasEditOwnPerm || existing.recordedById !== actorUserId)) {
      throw new ForbiddenException('You do not have permission to submit this transaction.');
    }

    if (accountContext.accountStatus !== AccountStatus.ACTIVE) {
      throw new BadRequestException(
        `Cannot submit transactions on an account with status ${accountContext.accountStatus}.`,
      );
    }

    await this.prisma.$transaction(
      async (tx) => {
        await this.acquireAccountLock(tx, existing.financialAccountId);
        const current = await tx.financialTransaction.findUnique({
          where: { id: existing.id },
        });
        if (!current) {
          throw new NotFoundException('Transaction not found.');
        }
        if (current.status !== TransactionStatus.DRAFT) {
          throw new BadRequestException(
            `Only DRAFT transactions can be submitted (current status: ${current.status}).`,
          );
        }

        await tx.financialTransaction.update({
          where: { id: existing.id },
          data: { status: TransactionStatus.SUBMITTED },
        });

        await this.auditService.log(
          {
            actorUserId,
            groupId: accountContext.groupId,
            financialAccountId: existing.financialAccountId,
            action: 'TRANSACTION_SUBMITTED',
            resourceType: 'FinancialTransaction',
            resourceId: existing.id,
          },
          tx,
        );
      },
      { maxWait: 10000, timeout: 20000 },
    );

    return this.loadTransactionDetails(existing.id);
  }

  async postTransaction(
    transactionId: string,
    actorUserId: string,
    dto?: PostTransactionDto,
  ) {
    const existing = await this.prisma.financialTransaction.findUnique({
      where: { id: transactionId },
      include: {
        references: {
          where: { provider: PROPOSED_JOURNAL_PROVIDER },
        },
      },
    });

    if (!existing) {
      throw new NotFoundException('Transaction not found.');
    }

    const accountContext = await this.rbacService.getActiveAccountContext(
      existing.financialAccountId,
      actorUserId,
    );
    if (!accountContext || !accountContext.permissions.includes('MANAGE_TRANSACTIONS')) {
      throw new ForbiddenException(
        'Posting transactions requires MANAGE_TRANSACTIONS permission on this account.',
      );
    }

    if (accountContext.accountStatus !== AccountStatus.ACTIVE) {
      throw new BadRequestException(
        `Cannot post transactions on an account with status ${accountContext.accountStatus}.`,
      );
    }

    const proposedLines =
      dto?.lines ??
      (existing.references[0]?.rawPayload as unknown as JournalLineInputDto[] | undefined);

    if (!proposedLines || proposedLines.length < 2) {
      throw new BadRequestException('Journal lines are required to post this transaction.');
    }

    const txAmount = toDecimal(existing.amount.toString());
    await this.validateJournalLines(existing.financialAccountId, txAmount, proposedLines);

    const postedId = await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT id FROM "FinancialAccount" WHERE id = ${existing.financialAccountId}::uuid FOR UPDATE`;

        const current = await tx.financialTransaction.findUnique({
          where: { id: existing.id },
        });
        if (!current) {
          throw new NotFoundException('Transaction not found.');
        }
        if (
          current.status === TransactionStatus.POSTED ||
          current.status === TransactionStatus.REVERSED
        ) {
          throw new ConflictException('Transaction has already been posted.');
        }

        const now = new Date();
        await tx.financialTransaction.update({
          where: { id: current.id },
          data: {
            status: TransactionStatus.POSTED,
            approvedById: actorUserId,
            postedAt: now,
          },
        });

        const entry = await this.createJournalEntryForTransaction(
          tx,
          current.financialAccountId,
          current.id,
          current.description,
          current.currency,
          actorUserId,
          now,
          proposedLines,
        );

        await this.auditService.log(
          {
            actorUserId,
            groupId: accountContext.groupId,
            financialAccountId: current.financialAccountId,
            action: 'TRANSACTION_POSTED',
            resourceType: 'FinancialTransaction',
            resourceId: current.id,
            newValues: {
              transactionNumber: current.transactionNumber,
              entryNumber: entry.entryNumber,
            },
          },
          tx,
        );

        return current.id;
      },
      { maxWait: 10000, timeout: 20000 },
    );

    return this.loadTransactionDetails(postedId);
  }

  async acquireAccountLock(
    tx: Prisma.TransactionClient,
    financialAccountId: string,
  ): Promise<void> {
    if (typeof (tx as { $executeRaw?: unknown }).$executeRaw === 'function') {
      await tx.$executeRaw`SELECT id FROM "FinancialAccount" WHERE id = ${financialAccountId}::uuid FOR UPDATE`;
    }
  }

  async reverseTransaction(
    transactionId: string,
    actorUserId: string,
    dto: ReverseTransactionDto,
  ) {
    const existing = await this.prisma.financialTransaction.findUnique({
      where: { id: transactionId },
    });

    if (!existing) {
      throw new NotFoundException('Transaction not found.');
    }

    const accountContext = await this.rbacService.getActiveAccountContext(
      existing.financialAccountId,
      actorUserId,
    );
    if (!accountContext || !accountContext.permissions.includes('MANAGE_TRANSACTIONS')) {
      throw new ForbiddenException(
        'Reversing transactions requires MANAGE_TRANSACTIONS permission on this account.',
      );
    }

    if (accountContext.accountStatus !== AccountStatus.ACTIVE) {
      throw new BadRequestException(
        `Cannot reverse transactions on an account with status ${accountContext.accountStatus}.`,
      );
    }

    const reversalTxId = await this.prisma.$transaction(
      async (tx) => {
        const reversal = await this.reverseTransactionInTx(
          tx,
          existing.financialAccountId,
          existing.id,
          actorUserId,
          accountContext.groupId,
          dto.reason,
        );
        return reversal.id;
      },
      { maxWait: 10000, timeout: 20000 },
    );

    return this.loadTransactionDetails(reversalTxId);
  }

  async reverseTransactionInTx(
    tx: Prisma.TransactionClient,
    financialAccountId: string,
    transactionId: string,
    actorUserId: string,
    groupId: string,
    rawReason: string,
  ) {
    await this.acquireAccountLock(tx, financialAccountId);

    const current = await tx.financialTransaction.findUnique({
      where: { id: transactionId },
      include: {
        journalEntries: {
          where: { isReversal: false },
          include: { lines: true },
        },
      },
    });
    if (!current || current.financialAccountId !== financialAccountId) {
      throw new NotFoundException('Transaction not found.');
    }
    if (current.status === TransactionStatus.REVERSED) {
      throw new ConflictException('This transaction has already been reversed.');
    }
    if (current.category === TransactionCategory.REVERSAL) {
      throw new BadRequestException('A reversal transaction cannot itself be reversed.');
    }
    if (current.status !== TransactionStatus.POSTED) {
      throw new BadRequestException('Only POSTED transactions can be reversed.');
    }

    const originalEntry = current.journalEntries[0];
    if (!originalEntry || originalEntry.lines.length < 2) {
      throw new BadRequestException('Original posted journal entry is missing.');
    }

    const now = new Date();
    const reversalTxNumber = this.generateCode('REV');
    const reason = rawReason.trim();

    const reversalTx = await tx.financialTransaction.create({
      data: {
        financialAccountId: current.financialAccountId,
        transactionNumber: reversalTxNumber,
        category: TransactionCategory.REVERSAL,
        status: TransactionStatus.POSTED,
        amount: current.amount,
        currency: current.currency,
        paymentMethod: current.paymentMethod,
        externalReference: current.externalReference,
        description: `Reversal of ${current.transactionNumber}: ${reason}`,
        transactionDate: now,
        recordedById: actorUserId,
        approvedById: actorUserId,
        postedAt: now,
        reversalOfId: current.id,
        reversalReason: reason,
      },
    });

    const reversingEntry = await tx.journalEntry.create({
      data: {
        financialAccountId: current.financialAccountId,
        transactionId: reversalTx.id,
        entryNumber: this.generateCode('JRN'),
        description: `Reversal of ${originalEntry.entryNumber}: ${reason}`,
        postedAt: now,
        postedById: actorUserId,
        isReversal: true,
        reversedEntryId: originalEntry.id,
        lines: {
          create: originalEntry.lines.map((line) => ({
            ledgerAccountId: line.ledgerAccountId,
            debitAmount: line.creditAmount,
            creditAmount: line.debitAmount,
            currency: line.currency,
            memo: line.memo ? `Reversal: ${line.memo}` : 'Reversal entry',
          })),
        },
      },
    });

    await tx.financialTransaction.update({
      where: { id: current.id },
      data: {
        status: TransactionStatus.REVERSED,
        reversedById: actorUserId,
        reversedAt: now,
        reversalReason: reason,
      },
    });

    await this.syncOperationalRecordsOnReversal(tx, current.id);

    await this.auditService.log(
      {
        actorUserId,
        groupId,
        financialAccountId: current.financialAccountId,
        action: 'TRANSACTION_REVERSED',
        resourceType: 'FinancialTransaction',
        resourceId: current.id,
        previousValues: { status: TransactionStatus.POSTED },
        newValues: {
          status: TransactionStatus.REVERSED,
          reversalTransactionId: reversalTx.id,
          reversingEntryNumber: reversingEntry.entryNumber,
          reason,
        },
      },
      tx,
    );

    return reversalTx;
  }

  private async syncOperationalRecordsOnReversal(
    tx: Prisma.TransactionClient,
    reversedTransactionId: string,
  ): Promise<void> {
    // 1. Fundraising Contribution + Pledge rollback
    if (tx.contribution && typeof tx.contribution.findFirst === 'function') {
      const contribution = await tx.contribution.findFirst({
        where: { transactionId: reversedTransactionId },
      });
      if (contribution && contribution.verificationStatus !== VerificationStatus.REVERSED) {
        await tx.contribution.update({
          where: { id: contribution.id },
          data: { verificationStatus: VerificationStatus.REVERSED },
        });
        if (contribution.pledgeId && tx.pledge) {
          const pledge = await tx.pledge.findUnique({ where: { id: contribution.pledgeId } });
          if (pledge) {
            const allocatedRaw = contribution.allocatedToPledgeAmount
              ? toDecimal(contribution.allocatedToPledgeAmount.toString())
              : new Decimal(0);
            const unallocatedRaw = contribution.unallocatedAmount
              ? toDecimal(contribution.unallocatedAmount.toString())
              : new Decimal(0);
            const hasAllocationBreakdown = allocatedRaw.plus(unallocatedRaw).greaterThan(0);
            const rollbackAmount = hasAllocationBreakdown
              ? allocatedRaw
              : toDecimal(contribution.amount.toString());

            const nextFulfilled = Decimal.max(
              new Decimal(0),
              toDecimal(pledge.fulfilledAmount.toString()).minus(rollbackAmount),
            );
            const target = toDecimal(pledge.amount.toString());
            const nextStatus = nextFulfilled.lessThanOrEqualTo(0)
              ? PledgeStatus.PENDING
              : nextFulfilled.greaterThanOrEqualTo(target)
                ? PledgeStatus.FULFILLED
                : PledgeStatus.PARTIALLY_FULFILLED;
            await tx.pledge.update({
              where: { id: pledge.id },
              data: {
                fulfilledAmount: new Prisma.Decimal(nextFulfilled.toFixed(4)),
                status: nextStatus,
              },
            });
          }
        }
      }
    }

    // 2. Expense payment rollback (and linked WelfareRequest if any)
    if (tx.expense && typeof tx.expense.findFirst === 'function') {
      const expense = await tx.expense.findFirst({
        where: { paymentTransactionId: reversedTransactionId },
      });
      if (expense && expense.status === ExpenseStatus.PAID) {
        await tx.expense.update({
          where: { id: expense.id },
          data: {
            status: ExpenseStatus.APPROVED,
            paymentTransactionId: null,
            paidAt: null,
          },
        });
        if (tx.welfareRequest && typeof tx.welfareRequest.findFirst === 'function') {
          const welfareReq = await tx.welfareRequest.findFirst({
            where: { expenseId: expense.id },
          });
          if (welfareReq && welfareReq.status === WelfareRequestStatus.PAID) {
            await tx.welfareRequest.update({
              where: { id: welfareReq.id },
              data: { status: WelfareRequestStatus.APPROVED },
            });
          }
        }
      }
    }

    // 4. Share purchase/redemption rollback + Distribution rollback
    if (tx.shareTransaction && typeof tx.shareTransaction.findFirst === 'function') {
      const shareTx = await tx.shareTransaction.findFirst({
        where: { transactionId: reversedTransactionId },
      });
      if (shareTx && tx.memberShareholding) {
        const holding = await tx.memberShareholding.findUnique({
          where: {
            financialAccountId_userId: {
              financialAccountId: shareTx.financialAccountId,
              userId: shareTx.userId,
            },
          },
        });
        if (holding) {
          const deltaShares = toDecimal(shareTx.shares.toString());
          const deltaVal = toDecimal(shareTx.totalAmount.toString());
          const isPurchase =
            shareTx.type === ShareTransactionType.PURCHASE ||
            shareTx.type === ShareTransactionType.ADDITIONAL_PURCHASE;
          const nextShares = isPurchase
            ? Decimal.max(new Decimal(0), toDecimal(holding.totalShares.toString()).minus(deltaShares))
            : toDecimal(holding.totalShares.toString()).plus(deltaShares);
          const nextVal = isPurchase
            ? Decimal.max(new Decimal(0), toDecimal(holding.totalValue.toString()).minus(deltaVal))
            : toDecimal(holding.totalValue.toString()).plus(deltaVal);
          await tx.memberShareholding.update({
            where: { id: holding.id },
            data: {
              totalShares: new Prisma.Decimal(nextShares.toFixed(4)),
              totalValue: new Prisma.Decimal(nextVal.toFixed(4)),
            },
          });
        }
      }
    }
    // 5. Savings & Lending rollback (Disbursement, InterestAssessment, LoanRepayment)
    if (tx.loan && typeof tx.loan.findFirst === 'function') {
      const disbursedLoan = await tx.loan.findFirst({
        where: { disbursementTransactionId: reversedTransactionId },
      });
      if (disbursedLoan) {
        await tx.loan.update({
          where: { id: disbursedLoan.id },
          data: {
            disbursementTransactionId: null,
            disbursedAt: null,
          },
        });
      }
    }
    if (tx.interestAssessment && typeof tx.interestAssessment.findFirst === 'function') {
      const assessment = await tx.interestAssessment.findFirst({
        where: { transactionId: reversedTransactionId },
      });
      if (assessment && tx.loan) {
        const loan = await tx.loan.findUnique({ where: { id: assessment.loanId } });
        if (loan) {
          const nextInterest = Decimal.max(
            new Decimal(0),
            toDecimal(loan.outstandingInterest.toString()).minus(
              toDecimal(assessment.interestAmount.toString()),
            ),
          );
          await tx.loan.update({
            where: { id: loan.id },
            data: {
              outstandingInterest: new Prisma.Decimal(nextInterest.toFixed(4)),
            },
          });
        }
      }
    }
    if (tx.loanRepayment && typeof tx.loanRepayment.findFirst === 'function') {
      const repayment = await tx.loanRepayment.findFirst({
        where: { transactionId: reversedTransactionId },
      });
      if (repayment && tx.loan) {
        const loan = await tx.loan.findUnique({ where: { id: repayment.loanId } });
        if (loan) {
          const nextPrincipal = toDecimal(loan.outstandingPrincipal.toString()).plus(
            toDecimal(repayment.allocatedToPrincipal.toString()),
          );
          const nextInterest = toDecimal(loan.outstandingInterest.toString()).plus(
            toDecimal(repayment.allocatedToInterest.toString()),
          );
          await tx.loan.update({
            where: { id: loan.id },
            data: {
              outstandingPrincipal: new Prisma.Decimal(nextPrincipal.toFixed(4)),
              outstandingInterest: new Prisma.Decimal(nextInterest.toFixed(4)),
              status:
                loan.status === LoanStatus.PAID_OFF ? LoanStatus.ACTIVE : loan.status,
            },
          });
        }
      }
    }
  }

  async getFinancialIntegrityReport(financialAccountId: string) {
    const ledgerSummary = await this.getAccountLedgerSummary(financialAccountId);
    const issues: Array<{
      severity: 'ERROR' | 'WARNING' | 'INFO';
      code: string;
      message: string;
      resourceType?: string;
      resourceId?: string;
    }> = [];

    if (!ledgerSummary.isBalanced) {
      issues.push({
        severity: 'ERROR',
        code: 'UNBALANCED_LEDGER',
        message: `Trial balance mismatch: total debits (${ledgerSummary.totalDebits}) != total credits (${ledgerSummary.totalCredits}).`,
        resourceType: 'FinancialAccount',
        resourceId: financialAccountId,
      });
    }

    const accountConfig = this.prisma.accountConfiguration
      ? await this.prisma.accountConfiguration.findUnique({
          where: { financialAccountId },
          select: { reconciliationPolicy: true },
        })
      : null;
    const reconciliationPolicy =
      accountConfig?.reconciliationPolicy ?? ReconciliationPolicy.EXTERNAL_RECONCILIATION_OPTIONAL;

    const [
      unpostedCount,
      unreconciledCount,
      openReconDiscrepancies,
      paidExpensesMissingTx,
      paidWelfareMissingTx,
      reversedContributionsNotSynced,
      pledgeRows,
    ] = await Promise.all([
      this.prisma.financialTransaction.count({
        where: {
          financialAccountId,
          status: { in: [TransactionStatus.DRAFT, TransactionStatus.SUBMITTED] },
        },
      }),
      this.prisma.financialTransaction.count({
        where: {
          financialAccountId,
          status: TransactionStatus.POSTED,
          verificationStatus: VerificationStatus.RECORDED,
        },
      }),
      this.prisma.reconciliationSession.count({
        where: {
          financialAccountId,
          status: ReconciliationSessionStatus.DISCREPANCY_DETECTED,
        },
      }),
      this.prisma.expense.count({
        where: {
          financialAccountId,
          status: ExpenseStatus.PAID,
          paymentTransactionId: null,
        },
      }),
      this.prisma.welfareRequest.count({
        where: {
          financialAccountId,
          status: WelfareRequestStatus.PAID,
          OR: [{ expenseId: null }, { expense: { paymentTransactionId: null } }],
        },
      }),
      this.prisma.contribution.count({
        where: {
          financialAccountId,
          verificationStatus: { not: VerificationStatus.REVERSED },
          transaction: { status: TransactionStatus.REVERSED },
        },
      }),
      this.prisma.pledge?.findMany
        ? this.prisma.pledge.findMany({
            where: { financialAccountId },
            select: { id: true, amount: true, fulfilledAmount: true },
          })
        : Promise.resolve([]),
    ]);

    const overAllocatedPledges = pledgeRows.filter((p) =>
      toDecimal(p.fulfilledAmount.toString()).greaterThan(toDecimal(p.amount.toString())),
    );

    if (paidExpensesMissingTx > 0) {
      issues.push({
        severity: 'ERROR',
        code: 'PAID_EXPENSE_MISSING_LEDGER_TX',
        message: `${paidExpensesMissingTx} paid expense(s) are missing a linked ledger payment transaction.`,
      });
    }
    if (paidWelfareMissingTx > 0) {
      issues.push({
        severity: 'ERROR',
        code: 'PAID_WELFARE_MISSING_LEDGER_TX',
        message: `${paidWelfareMissingTx} paid welfare request(s) are missing a linked ledger payout transaction.`,
      });
    }
    if (reversedContributionsNotSynced > 0) {
      issues.push({
        severity: 'ERROR',
        code: 'REVERSED_CONTRIBUTION_DESYNC',
        message: `${reversedContributionsNotSynced} contribution(s) have a REVERSED ledger transaction but operational status is not REVERSED.`,
      });
    }
    if (overAllocatedPledges.length > 0) {
      issues.push({
        severity: 'WARNING',
        code: 'PLEDGE_OVER_ALLOCATION_ANOMALY',
        message: `${overAllocatedPledges.length} pledge(s) have fulfilledAmount exceeding pledged amount (historical anomaly for review).`,
      });
    }
    if (
      reconciliationPolicy !== ReconciliationPolicy.INTERNAL_ONLY &&
      openReconDiscrepancies > 0
    ) {
      issues.push({
        severity: 'WARNING',
        code: 'OPEN_RECONCILIATION_DISCREPANCIES',
        message: `${openReconDiscrepancies} reconciliation session(s) have unresolved discrepancies.`,
      });
    }
    if (unpostedCount > 0) {
      issues.push({
        severity: 'INFO',
        code: 'UNPOSTED_TRANSACTIONS',
        message: `${unpostedCount} draft/submitted transaction(s) are awaiting posting.`,
      });
    }
    if (reconciliationPolicy === ReconciliationPolicy.EXTERNAL_RECONCILIATION_OPTIONAL && unreconciledCount > 0) {
      issues.push({
        severity: 'INFO',
        code: 'AWAITING_EXTERNAL_RECONCILIATION',
        message: `${unreconciledCount} posted transaction(s) are awaiting optional external statement reconciliation.`,
      });
    } else if (
      reconciliationPolicy === ReconciliationPolicy.EXTERNAL_RECONCILIATION_REQUIRED &&
      unreconciledCount > 0
    ) {
      issues.push({
        severity: 'WARNING',
        code: 'EXTERNAL_RECONCILIATION_REQUIRED',
        message: `External reconciliation is required: ${unreconciledCount} posted transaction(s) await statement reconciliation.`,
      });
    }

    return {
      isHealthy: !issues.some((i) => i.severity === 'ERROR'),
      reconciliationPolicy,
      recordedBalance: ledgerSummary.recordedBalance,
      isLedgerBalanced: ledgerSummary.isBalanced,
      summary: {
        unpostedCount,
        unreconciledCount,
        openReconDiscrepancies,
        paidExpensesMissingTx,
        paidWelfareMissingTx,
        reversedContributionsNotSynced,
        overAllocatedPledgeCount: overAllocatedPledges.length,
      },
      issues,
    };
  }

  async listTransactions(
    financialAccountId: string,
    options?: { limit?: number; offset?: number },
  ) {
    const take = Math.min(Math.max(options?.limit ?? 100, 1), 200);
    const skip = Math.max(options?.offset ?? 0, 0);
    return this.prisma.financialTransaction.findMany({
      where: { financialAccountId },
      take,
      skip,
      include: {
        recordedBy: { select: { id: true, fullName: true, email: true } },
        approvedBy: { select: { id: true, fullName: true, email: true } },
        reversedBy: { select: { id: true, fullName: true, email: true } },
        reversalOf: { select: { id: true, transactionNumber: true } },
        reversedByTransactions: { select: { id: true, transactionNumber: true, createdAt: true } },
        journalEntries: {
          include: {
            lines: {
              include: {
                ledgerAccount: { select: { id: true, code: true, name: true, category: true } },
              },
            },
          },
        },
        references: true,
      },
      orderBy: [{ transactionDate: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async getTransactionById(transactionId: string, userId: string) {
    const existing = await this.prisma.financialTransaction.findUnique({
      where: { id: transactionId },
      select: { id: true, financialAccountId: true },
    });
    if (!existing) {
      throw new NotFoundException('Transaction not found.');
    }

    const accountContext = await this.rbacService.getActiveAccountContext(
      existing.financialAccountId,
      userId,
    );
    if (!accountContext || !accountContext.permissions.includes('VIEW_ACCOUNT')) {
      throw new ForbiddenException('You do not have access to this transaction.');
    }

    return this.loadTransactionDetails(existing.id);
  }

  getAssetCodeForPaymentMethod(method?: PaymentMethod | null): string {
    return method === PaymentMethod.MPESA ? '1100' : '1000';
  }

  /**
   * Shared atomic double-entry posting helper for Phase 4 domain workflows
   * (Fundraising, Expenses, Shares, Savings & Lending, Welfare).
   * Must be invoked inside an active Prisma $transaction client.
   */
  async postAutomatedTransactionInTx(
    tx: Prisma.TransactionClient,
    params: {
      financialAccountId: string;
      groupId: string;
      currency: string;
      actorUserId: string;
      category: TransactionCategory;
      amount: Decimal;
      description: string;
      transactionDate: Date;
      paymentMethod?: PaymentMethod | null;
      externalReference?: string | null;
      idempotencyKey?: string | null;
      lines: Array<{
        ledgerCode: string;
        debitAmount: Decimal;
        creditAmount: Decimal;
        memo?: string;
      }>;
      referenceTag?: {
        provider: string;
        referenceCode: string;
        rawPayload?: Prisma.InputJsonValue;
      };
    },
  ) {
    const {
      financialAccountId,
      groupId,
      currency,
      actorUserId,
      category,
      amount,
      description,
      transactionDate,
      paymentMethod,
      externalReference,
      lines,
      referenceTag,
    } = params;

    if (!amount.isFinite() || !amount.greaterThan(0)) {
      throw new BadRequestException('Transaction amount must be greater than zero.');
    }
    if (!lines || lines.length < 2) {
      throw new BadRequestException('Double-entry journal requires at least two lines.');
    }

    const totalDebits = sumMoney(lines.map((l) => l.debitAmount));
    const totalCredits = sumMoney(lines.map((l) => l.creditAmount));
    if (!totalDebits.equals(totalCredits) || !totalDebits.equals(amount)) {
      throw new BadRequestException(
        `Unbalanced automated journal entry: debits (${formatMoneyString(totalDebits)}), credits (${formatMoneyString(totalCredits)}), amount (${formatMoneyString(amount)}).`,
      );
    }

    await tx.$executeRaw`SELECT id FROM "FinancialAccount" WHERE id = ${financialAccountId}::uuid FOR UPDATE`;

    const idempotencyKey = params.idempotencyKey?.trim() || null;
    if (idempotencyKey) {
      const duplicate = await tx.financialTransaction.findUnique({
        where: {
          financialAccountId_idempotencyKey: {
            financialAccountId,
            idempotencyKey,
          },
        },
      });
      if (duplicate) {
        throw new ConflictException(
          `Duplicate transaction prevented (idempotencyKey "${idempotencyKey}" already used).`,
        );
      }
    }

    const codes = Array.from(new Set(lines.map((l) => l.ledgerCode)));
    let ledgerAccounts = await tx.ledgerAccount.findMany({
      where: { financialAccountId, code: { in: codes } },
      select: { id: true, code: true },
    });
    let codeToId = new Map(ledgerAccounts.map((a) => [a.code, a.id]));
    const missingDefaultCodes = codes.filter(
      (c) => !codeToId.has(c) && DEFAULT_LEDGER_ACCOUNTS.some((d) => d.code === c),
    );
    if (missingDefaultCodes.length > 0 && tx.ledgerAccount.createMany) {
      await tx.ledgerAccount.createMany({
        data: DEFAULT_LEDGER_ACCOUNTS.filter((d) => missingDefaultCodes.includes(d.code)).map(
          (acct) => ({
            financialAccountId,
            code: acct.code,
            name: acct.name,
            category: acct.category,
            normalBalance: acct.normalBalance,
            isSystem: true,
          }),
        ),
        skipDuplicates: true,
      });
      ledgerAccounts = await tx.ledgerAccount.findMany({
        where: { financialAccountId, code: { in: codes } },
        select: { id: true, code: true },
      });
      codeToId = new Map(ledgerAccounts.map((a) => [a.code, a.id]));
    }
    for (const code of codes) {
      if (!codeToId.has(code)) {
        throw new BadRequestException(`Ledger account code "${code}" is missing on this account.`);
      }
    }

    const now = new Date();
    const txNumber = this.generateCode('TXN');
    const createdTx = await tx.financialTransaction.create({
      data: {
        financialAccountId,
        transactionNumber: txNumber,
        category,
        status: TransactionStatus.POSTED,
        amount: new Prisma.Decimal(amount.toFixed(4)),
        currency,
        paymentMethod: paymentMethod ?? null,
        externalReference: externalReference?.trim() || null,
        description: description.trim(),
        transactionDate,
        recordedById: actorUserId,
        approvedById: actorUserId,
        postedAt: now,
        idempotencyKey,
      },
    });

    if (referenceTag) {
      await tx.transactionReference.create({
        data: {
          transactionId: createdTx.id,
          provider: referenceTag.provider,
          referenceCode: referenceTag.referenceCode,
          rawPayload: referenceTag.rawPayload,
        },
      });
    }

    const entry = await tx.journalEntry.create({
      data: {
        financialAccountId,
        transactionId: createdTx.id,
        entryNumber: this.generateCode('JRN'),
        description: description.trim(),
        postedAt: now,
        postedById: actorUserId,
        isReversal: false,
        lines: {
          create: lines.map((line) => ({
            ledgerAccountId: codeToId.get(line.ledgerCode)!,
            debitAmount: new Prisma.Decimal(line.debitAmount.toFixed(4)),
            creditAmount: new Prisma.Decimal(line.creditAmount.toFixed(4)),
            currency,
            memo: line.memo?.trim() || null,
          })),
        },
      },
    });

    await this.auditService.log(
      {
        actorUserId,
        groupId,
        financialAccountId,
        action: 'TRANSACTION_POSTED',
        resourceType: 'FinancialTransaction',
        resourceId: createdTx.id,
        newValues: {
          transactionNumber: createdTx.transactionNumber,
          category,
          amount: formatMoneyString(amount),
          entryNumber: entry.entryNumber,
        },
      },
      tx,
    );

    return createdTx;
  }

  private async loadTransactionDetails(
    transactionId: string,
    tx?: Prisma.TransactionClient,
  ) {
    const client = tx ?? this.prisma;
    return client.financialTransaction.findUnique({
      where: { id: transactionId },
      include: {
        recordedBy: { select: { id: true, fullName: true, email: true } },
        approvedBy: { select: { id: true, fullName: true, email: true } },
        reversedBy: { select: { id: true, fullName: true, email: true } },
        reversalOf: { select: { id: true, transactionNumber: true } },
        reversedByTransactions: { select: { id: true, transactionNumber: true, createdAt: true } },
        journalEntries: {
          include: {
            lines: {
              include: {
                ledgerAccount: { select: { id: true, code: true, name: true, category: true } },
              },
            },
          },
        },
        references: true,
      },
    });
  }

  private async createJournalEntryForTransaction(
    tx: Prisma.TransactionClient,
    financialAccountId: string,
    transactionId: string,
    description: string,
    currency: string,
    postedById: string,
    postedAt: Date,
    lines: JournalLineInputDto[],
  ) {
    return tx.journalEntry.create({
      data: {
        financialAccountId,
        transactionId,
        entryNumber: this.generateCode('JRN'),
        description,
        postedAt,
        postedById,
        isReversal: false,
        lines: {
          create: lines.map((line) => ({
            ledgerAccountId: line.ledgerAccountId,
            debitAmount: new Prisma.Decimal(toDecimal(line.debitAmount).toFixed(4)),
            creditAmount: new Prisma.Decimal(toDecimal(line.creditAmount).toFixed(4)),
            currency,
            memo: line.memo?.trim() || null,
          })),
        },
      },
    });
  }

  private async validateJournalLines(
    financialAccountId: string,
    expectedAmount: Decimal,
    lines: JournalLineInputDto[],
  ): Promise<void> {
    if (!lines || lines.length < 2) {
      throw new BadRequestException('A double-entry journal must contain at least two lines.');
    }

    const ledgerAccountIds = Array.from(new Set(lines.map((l) => l.ledgerAccountId)));
    const matchingLedgerAccounts = await this.prisma.ledgerAccount.findMany({
      where: {
        financialAccountId,
        id: { in: ledgerAccountIds },
      },
      select: { id: true },
    });

    if (matchingLedgerAccounts.length !== ledgerAccountIds.length) {
      throw new BadRequestException(
        'One or more ledgerAccountId values do not belong to this financial account.',
      );
    }

    const debits: Decimal[] = [];
    const credits: Decimal[] = [];

    for (const line of lines) {
      const debit = this.parseNonNegativeMoney(line.debitAmount, 'debitAmount');
      const credit = this.parseNonNegativeMoney(line.creditAmount, 'creditAmount');

      if (debit.greaterThan(0) && credit.greaterThan(0)) {
        throw new BadRequestException(
          'A single journal line cannot have both positive debit and credit amounts.',
        );
      }
      if (debit.equals(0) && credit.equals(0)) {
        throw new BadRequestException(
          'Each journal line must have either a positive debitAmount or creditAmount.',
        );
      }

      debits.push(debit);
      credits.push(credit);
    }

    const totalDebits = sumMoney(debits);
    const totalCredits = sumMoney(credits);

    if (!totalDebits.greaterThan(0) || !totalDebits.equals(totalCredits)) {
      throw new BadRequestException(
        `Unbalanced journal entry: total debits (${formatMoneyString(totalDebits)}) must equal total credits (${formatMoneyString(totalCredits)}).`,
      );
    }

    if (!totalDebits.equals(expectedAmount)) {
      throw new BadRequestException(
        `Journal total (${formatMoneyString(totalDebits)}) must match transaction amount (${formatMoneyString(expectedAmount)}).`,
      );
    }
  }

  private parsePositiveMoney(raw: string, label: string): Decimal {
    const val = this.parseNonNegativeMoney(raw, label);
    if (!val.greaterThan(0)) {
      throw new BadRequestException(`${label} must be greater than zero.`);
    }
    return val;
  }

  private parseNonNegativeMoney(raw: string, label: string): Decimal {
    if (typeof raw !== 'string' || !/^\d+(\.\d{1,4})?$/.test(raw.trim())) {
      throw new BadRequestException(`${label} must be a valid non-negative decimal string.`);
    }
    const dec = toDecimal(raw.trim());
    if (!dec.isFinite() || dec.isNegative()) {
      throw new BadRequestException(`${label} must be a finite non-negative amount.`);
    }
    return dec;
  }

  private generateCode(prefix: string): string {
    const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
    return `${prefix}-${datePart}-${rand}`;
  }
}
