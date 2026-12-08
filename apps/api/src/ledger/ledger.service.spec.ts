import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  LedgerAccountCategory,
  NormalBalance,
  Prisma,
  TransactionCategory,
  TransactionStatus,
} from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { ActiveAccountContext, RbacService } from '../rbac/rbac.service';
import { LedgerService } from './ledger.service';

describe('LedgerService', () => {
  const accountId = '11111111-1111-4111-8111-111111111111';
  const cashId = '22222222-2222-4222-8222-222222222222';
  const incomeId = '33333333-3333-4333-8333-333333333333';

  let service: LedgerService;
  let prisma: {
    ledgerAccount: { findMany: jest.Mock; findUnique: jest.Mock; create: jest.Mock; createMany: jest.Mock };
    journalLine: { groupBy: jest.Mock };
    journalEntry: { create: jest.Mock };
    financialTransaction: {
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      findMany: jest.Mock;
      count: jest.Mock;
    };
    transactionReference: { create: jest.Mock };
    $executeRaw: jest.Mock;
    $transaction: jest.Mock;
  };
  let rbacService: { getActiveAccountContext: jest.Mock };
  let auditService: { log: jest.Mock };

  const activeCtx: ActiveAccountContext = {
    membershipId: 'am-1',
    accountId,
    groupId: 'grp-1',
    accountStatus: 'ACTIVE',
    accountType: 'FUNDRAISING',
    currency: 'KES',
    roleId: 'r-owner',
    roleCode: 'OWNER',
    roleName: 'Group Owner',
    permissions: ['VIEW_ACCOUNT', 'VIEW_SUMMARY', 'RECORD_TRANSACTION', 'MANAGE_TRANSACTIONS'],
  };

  beforeEach(() => {
    prisma = {
      ledgerAccount: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        createMany: jest.fn(),
      },
      journalLine: { groupBy: jest.fn() },
      journalEntry: { create: jest.fn() },
      financialTransaction: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
      },
      transactionReference: { create: jest.fn() },
      $executeRaw: jest.fn().mockResolvedValue(1),
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma)),
    };

    rbacService = { getActiveAccountContext: jest.fn().mockResolvedValue(activeCtx) };
    auditService = { log: jest.fn().mockResolvedValue(undefined) };

    service = new LedgerService(
      prisma as unknown as PrismaService,
      rbacService as unknown as RbacService,
      auditService as unknown as AuditService,
    );
  });

  it('rejects unbalanced journal entries and invalid monetary values', async () => {
    prisma.ledgerAccount.findMany.mockResolvedValue([{ id: cashId }, { id: incomeId }]);

    await expect(
      service.createTransaction(accountId, 'user-1', activeCtx, {
        category: TransactionCategory.CONTRIBUTION,
        amount: '1000.00',
        description: 'Unbalanced entry',
        transactionDate: '2026-12-05T10:00:00.000Z',
        postImmediately: true,
        lines: [
          { ledgerAccountId: cashId, debitAmount: '1000.00', creditAmount: '0' },
          { ledgerAccountId: incomeId, debitAmount: '0', creditAmount: '900.00' },
        ],
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.createTransaction(accountId, 'user-1', activeCtx, {
        category: TransactionCategory.CONTRIBUTION,
        amount: '-50.00',
        description: 'Negative amount',
        transactionDate: '2026-12-05T10:00:00.000Z',
        lines: [
          { ledgerAccountId: cashId, debitAmount: '50.00', creditAmount: '0' },
          { ledgerAccountId: incomeId, debitAmount: '0', creditAmount: '50.00' },
        ],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('posts balanced double-entry transaction atomically with row lock', async () => {
    prisma.ledgerAccount.findMany.mockResolvedValue([{ id: cashId }, { id: incomeId }]);
    prisma.financialTransaction.findUnique
      .mockResolvedValueOnce(null) // idempotency check
      .mockResolvedValueOnce({ id: 'tx-1', status: TransactionStatus.POSTED }); // loadTransactionDetails
    prisma.financialTransaction.create.mockResolvedValue({
      id: 'tx-1',
      transactionNumber: 'TXN-20261205-ABCD',
      description: 'Member contribution',
    });
    prisma.journalEntry.create.mockResolvedValue({
      id: 'je-1',
      entryNumber: 'JRN-20261205-1234',
    });

    const result = await service.createTransaction(accountId, 'user-1', activeCtx, {
      category: TransactionCategory.CONTRIBUTION,
      amount: '1500.50',
      description: 'Member contribution',
      transactionDate: '2026-12-05T10:00:00.000Z',
      idempotencyKey: 'idem-1',
      postImmediately: true,
      lines: [
        { ledgerAccountId: cashId, debitAmount: '1500.50', creditAmount: '0' },
        { ledgerAccountId: incomeId, debitAmount: '0', creditAmount: '1500.50' },
      ],
    });

    expect(result?.status).toBe(TransactionStatus.POSTED);
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
    expect(prisma.journalEntry.create).toHaveBeenCalledTimes(1);
  });

  it('prevents duplicate posting via idempotencyKey and already-posted check', async () => {
    prisma.ledgerAccount.findMany.mockResolvedValue([{ id: cashId }, { id: incomeId }]);
    prisma.financialTransaction.findUnique.mockResolvedValue({ id: 'existing-tx' });

    await expect(
      service.createTransaction(accountId, 'user-1', activeCtx, {
        category: TransactionCategory.CONTRIBUTION,
        amount: '500.00',
        description: 'Duplicate',
        transactionDate: '2026-12-05T10:00:00.000Z',
        idempotencyKey: 'idem-dup',
        postImmediately: true,
        lines: [
          { ledgerAccountId: cashId, debitAmount: '500.00', creditAmount: '0' },
          { ledgerAccountId: incomeId, debitAmount: '0', creditAmount: '500.00' },
        ],
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('reverses a posted transaction with inverted journal lines and preserves original', async () => {
    prisma.financialTransaction.findUnique
      .mockResolvedValueOnce({
        id: 'tx-1',
        financialAccountId: accountId,
        transactionNumber: 'TXN-1',
        amount: new Prisma.Decimal('1000.0000'),
        currency: 'KES',
        status: TransactionStatus.POSTED,
        journalEntries: [
          {
            id: 'je-1',
            entryNumber: 'JRN-1',
            lines: [
              {
                ledgerAccountId: cashId,
                debitAmount: new Prisma.Decimal('1000.0000'),
                creditAmount: new Prisma.Decimal('0'),
                currency: 'KES',
                memo: 'Cash',
              },
              {
                ledgerAccountId: incomeId,
                debitAmount: new Prisma.Decimal('0'),
                creditAmount: new Prisma.Decimal('1000.0000'),
                currency: 'KES',
                memo: 'Income',
              },
            ],
          },
        ],
      })
      .mockResolvedValueOnce({
        id: 'tx-1',
        financialAccountId: accountId,
        transactionNumber: 'TXN-1',
        amount: new Prisma.Decimal('1000.0000'),
        currency: 'KES',
        status: TransactionStatus.POSTED,
        journalEntries: [
          {
            id: 'je-1',
            entryNumber: 'JRN-1',
            isReversal: false,
            lines: [
              { ledgerAccountId: cashId, debitAmount: new Prisma.Decimal('1000'), creditAmount: new Prisma.Decimal('0'), currency: 'KES', memo: null },
              { ledgerAccountId: incomeId, debitAmount: new Prisma.Decimal('0'), creditAmount: new Prisma.Decimal('1000'), currency: 'KES', memo: null },
            ],
          },
        ],
      })
      .mockResolvedValueOnce({
        id: 'tx-rev',
        category: TransactionCategory.REVERSAL,
        status: TransactionStatus.POSTED,
      });

    prisma.financialTransaction.create.mockResolvedValue({ id: 'tx-rev' });
    prisma.journalEntry.create.mockResolvedValue({ id: 'je-rev', entryNumber: 'JRN-REV' });

    const rev = await service.reverseTransaction('tx-1', 'user-1', {
      reason: 'Recorded wrong amount',
    });

    expect(rev?.category).toBe(TransactionCategory.REVERSAL);
    const createdEntryData = prisma.journalEntry.create.mock.calls[0][0].data;
    expect(createdEntryData.isReversal).toBe(true);
    expect(createdEntryData.reversedEntryId).toBe('je-1');
    expect(createdEntryData.lines.create[0].creditAmount.toString()).toBe('1000');
    expect(createdEntryData.lines.create[1].debitAmount.toString()).toBe('1000');
  });

  it('derives accurate balances from posted journal lines using Decimal arithmetic', async () => {
    prisma.ledgerAccount.findMany.mockResolvedValue([
      {
        id: cashId,
        code: '1000',
        name: 'Cash & Bank',
        category: LedgerAccountCategory.ASSET,
        normalBalance: NormalBalance.DEBIT,
        isSystem: true,
      },
      {
        id: incomeId,
        code: '4000',
        name: 'Contributions & Income',
        category: LedgerAccountCategory.INCOME,
        normalBalance: NormalBalance.CREDIT,
        isSystem: true,
      },
    ]);

    prisma.journalLine.groupBy.mockResolvedValue([
      {
        ledgerAccountId: cashId,
        _sum: {
          debitAmount: new Prisma.Decimal('2500.7500'),
          creditAmount: new Prisma.Decimal('400.2500'),
        },
      },
      {
        ledgerAccountId: incomeId,
        _sum: {
          debitAmount: new Prisma.Decimal('0'),
          creditAmount: new Prisma.Decimal('2100.5000'),
        },
      },
    ]);

    const summary = await service.getAccountLedgerSummary(accountId);
    expect(summary.recordedBalance).toBe('2100.50');
    expect(summary.totalDebits).toBe('2500.75');
    expect(summary.totalCredits).toBe('2500.75');
    expect(summary.isBalanced).toBe(true);
  });

  it('submits a draft transaction and posts it atomically', async () => {
    prisma.financialTransaction.findUnique
      .mockResolvedValueOnce({
        id: 'tx-draft',
        financialAccountId: accountId,
        recordedById: 'user-1',
        status: TransactionStatus.DRAFT,
      })
      .mockResolvedValueOnce({
        id: 'tx-draft',
        financialAccountId: accountId,
        recordedById: 'user-1',
        status: TransactionStatus.DRAFT,
      })
      .mockResolvedValueOnce({
        id: 'tx-draft',
        status: TransactionStatus.SUBMITTED,
      })
      .mockResolvedValueOnce({
        id: 'tx-draft',
        financialAccountId: accountId,
        transactionNumber: 'TXN-DRAFT',
        description: 'Draft entry',
        currency: 'KES',
        amount: new Prisma.Decimal('500.0000'),
        status: TransactionStatus.SUBMITTED,
        references: [
          {
            provider: 'PROPOSED_JOURNAL',
            rawPayload: [
              { ledgerAccountId: cashId, debitAmount: '500.00', creditAmount: '0' },
              { ledgerAccountId: incomeId, debitAmount: '0', creditAmount: '500.00' },
            ],
          },
        ],
      })
      .mockResolvedValueOnce({
        id: 'tx-draft',
        financialAccountId: accountId,
        transactionNumber: 'TXN-DRAFT',
        description: 'Draft entry',
        currency: 'KES',
        status: TransactionStatus.SUBMITTED,
      })
      .mockResolvedValueOnce({
        id: 'tx-draft',
        status: TransactionStatus.POSTED,
      });

    prisma.ledgerAccount.findMany.mockResolvedValue([{ id: cashId }, { id: incomeId }]);
    prisma.journalEntry.create.mockResolvedValue({ id: 'je-2', entryNumber: 'JRN-2' });

    const submitted = await service.submitTransaction('tx-draft', 'user-1');
    expect(submitted?.status).toBe(TransactionStatus.SUBMITTED);

    const posted = await service.postTransaction('tx-draft', 'user-1');
    expect(posted?.status).toBe(TransactionStatus.POSTED);
    expect(prisma.$executeRaw).toHaveBeenCalled();
  });

  it('prevents double posting and double reversal to preserve immutable history', async () => {
    prisma.financialTransaction.findUnique
      .mockResolvedValueOnce({
        id: 'tx-posted',
        financialAccountId: accountId,
        amount: new Prisma.Decimal('500.0000'),
        status: TransactionStatus.POSTED,
        references: [
          {
            provider: 'PROPOSED_JOURNAL',
            rawPayload: [
              { ledgerAccountId: cashId, debitAmount: '500.00', creditAmount: '0' },
              { ledgerAccountId: incomeId, debitAmount: '0', creditAmount: '500.00' },
            ],
          },
        ],
      })
      .mockResolvedValueOnce({
        id: 'tx-posted',
        status: TransactionStatus.POSTED,
      });
    prisma.ledgerAccount.findMany.mockResolvedValue([{ id: cashId }, { id: incomeId }]);

    await expect(service.postTransaction('tx-posted', 'user-1')).rejects.toThrow(ConflictException);

    prisma.financialTransaction.findUnique
      .mockResolvedValueOnce({
        id: 'tx-rev',
        financialAccountId: accountId,
        status: TransactionStatus.REVERSED,
        journalEntries: [],
      })
      .mockResolvedValueOnce({
        id: 'tx-rev',
        financialAccountId: accountId,
        status: TransactionStatus.REVERSED,
      });

    await expect(
      service.reverseTransaction('tx-rev', 'user-1', { reason: 'Second attempt' }),
    ).rejects.toThrow(ConflictException);
  });

  it('links an adjustment transaction to the original transaction', async () => {
    const origId = '44444444-4444-4444-8444-444444444444';
    prisma.ledgerAccount.findMany.mockResolvedValue([{ id: cashId }, { id: incomeId }]);
    prisma.financialTransaction.findFirst.mockResolvedValue({ id: origId });
    prisma.financialTransaction.findUnique.mockResolvedValueOnce({
      id: 'tx-adj',
      category: TransactionCategory.ADJUSTMENT,
      status: TransactionStatus.POSTED,
    });
    prisma.financialTransaction.create.mockResolvedValue({
      id: 'tx-adj',
      transactionNumber: 'TXN-ADJ',
      description: 'Correction entry',
    });
    prisma.journalEntry.create.mockResolvedValue({ id: 'je-adj', entryNumber: 'JRN-ADJ' });

    const adj = await service.createTransaction(accountId, 'user-1', activeCtx, {
      category: TransactionCategory.ADJUSTMENT,
      amount: '100.00',
      description: 'Correction entry',
      transactionDate: '2026-12-05T10:00:00.000Z',
      postImmediately: true,
      referenceTransactionId: origId,
      lines: [
        { ledgerAccountId: cashId, debitAmount: '100.00', creditAmount: '0' },
        { ledgerAccountId: incomeId, debitAmount: '0', creditAmount: '100.00' },
      ],
    });

    expect(adj?.category).toBe(TransactionCategory.ADJUSTMENT);
    expect(prisma.transactionReference.create).toHaveBeenCalledWith({
      data: {
        transactionId: 'tx-adj',
        provider: 'ADJUSTMENT_ORIGINAL_TX',
        referenceCode: origId,
      },
    });
  });

  it('rejects cross-account ledgerAccountId and mismatched line totals', async () => {
    prisma.ledgerAccount.findMany.mockResolvedValue([{ id: cashId }]); // missing incomeId
    await expect(
      service.createTransaction(accountId, 'user-1', activeCtx, {
        category: TransactionCategory.CONTRIBUTION,
        amount: '100.00',
        description: 'Cross account attempt',
        transactionDate: '2026-12-05T10:00:00.000Z',
        lines: [
          { ledgerAccountId: cashId, debitAmount: '100.00', creditAmount: '0' },
          { ledgerAccountId: incomeId, debitAmount: '0', creditAmount: '100.00' },
        ],
      }),
    ).rejects.toThrow(BadRequestException);

    prisma.ledgerAccount.findMany.mockResolvedValue([{ id: cashId }, { id: incomeId }]);
    await expect(
      service.createTransaction(accountId, 'user-1', activeCtx, {
        category: TransactionCategory.CONTRIBUTION,
        amount: '200.00',
        description: 'Amount mismatch',
        transactionDate: '2026-12-05T10:00:00.000Z',
        lines: [
          { ledgerAccountId: cashId, debitAmount: '100.00', creditAmount: '0' },
          { ledgerAccountId: incomeId, debitAmount: '0', creditAmount: '100.00' },
        ],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('prevents reversing a REVERSAL transaction and enforces ownership on EDIT_OWN_UNPOSTED_TRANSACTION', async () => {
    prisma.financialTransaction.findUnique
      .mockResolvedValueOnce({
        id: 'tx-rev-1',
        financialAccountId: accountId,
        category: TransactionCategory.REVERSAL,
        status: TransactionStatus.POSTED,
      })
      .mockResolvedValueOnce({
        id: 'tx-rev-1',
        financialAccountId: accountId,
        category: TransactionCategory.REVERSAL,
        status: TransactionStatus.POSTED,
        journalEntries: [{ id: 'je-rev', lines: [{}, {}] }],
      });

    await expect(
      service.reverseTransaction('tx-rev-1', 'user-1', { reason: 'Cannot reverse reversal' }),
    ).rejects.toThrow(BadRequestException);

    rbacService.getActiveAccountContext.mockResolvedValueOnce({
      ...activeCtx,
      permissions: ['VIEW_ACCOUNT', 'EDIT_OWN_UNPOSTED_TRANSACTION'],
    });
    prisma.financialTransaction.findUnique.mockResolvedValueOnce({
      id: 'tx-other',
      financialAccountId: accountId,
      recordedById: 'other-user',
      status: TransactionStatus.DRAFT,
    });

    await expect(service.submitTransaction('tx-other', 'user-1')).rejects.toThrow(
      'You do not have permission to submit this transaction.',
    );
  });

  it('reports financial integrity issues when operational records are desynchronized from ledger', async () => {
    prisma.ledgerAccount.findMany.mockResolvedValue([]);
    prisma.journalLine.groupBy.mockResolvedValue([]);
    prisma.financialTransaction.count
      .mockResolvedValueOnce(1) // unposted
      .mockResolvedValueOnce(2); // unreconciled
    (prisma as unknown as Record<string, unknown>).reconciliationSession = {
      count: jest.fn().mockResolvedValue(0),
    };
    (prisma as unknown as Record<string, unknown>).expense = {
      count: jest.fn().mockResolvedValue(1),
    };
    (prisma as unknown as Record<string, unknown>).welfareRequest = {
      count: jest.fn().mockResolvedValue(0),
    };
    (prisma as unknown as Record<string, unknown>).contribution = {
      count: jest.fn().mockResolvedValue(0),
    };

    const report = await service.getFinancialIntegrityReport(accountId);
    expect(report.isHealthy).toBe(false);
    expect(report.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'PAID_EXPENSE_MISSING_LEDGER_TX', severity: 'ERROR' }),
        expect.objectContaining({ code: 'UNPOSTED_TRANSACTIONS', severity: 'INFO' }),
      ]),
    );
  });

  it('respects account reconciliationPolicy in financial integrity reports', async () => {
    prisma.ledgerAccount.findMany.mockResolvedValue([]);
    prisma.journalLine.groupBy.mockResolvedValue([]);
    (prisma as unknown as Record<string, unknown>).reconciliationSession = {
      count: jest.fn().mockResolvedValue(0),
    };
    (prisma as unknown as Record<string, unknown>).expense = {
      count: jest.fn().mockResolvedValue(0),
    };
    (prisma as unknown as Record<string, unknown>).welfareRequest = {
      count: jest.fn().mockResolvedValue(0),
    };
    (prisma as unknown as Record<string, unknown>).contribution = {
      count: jest.fn().mockResolvedValue(0),
    };

    // 1. INTERNAL_ONLY: unreconciledCount does not trigger reconciliation warnings/info
    (prisma as unknown as Record<string, unknown>).accountConfiguration = {
      findUnique: jest.fn().mockResolvedValue({ reconciliationPolicy: 'INTERNAL_ONLY' }),
    };
    prisma.financialTransaction.count
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(5);
    const internalReport = await service.getFinancialIntegrityReport(accountId);
    expect(internalReport.isHealthy).toBe(true);
    expect(internalReport.reconciliationPolicy).toBe('INTERNAL_ONLY');
    expect(internalReport.issues.find((i) => i.code.includes('RECONCILIATION'))).toBeUndefined();

    // 2. EXTERNAL_RECONCILIATION_REQUIRED: unreconciledCount triggers WARNING
    (prisma as unknown as Record<string, unknown>).accountConfiguration = {
      findUnique: jest.fn().mockResolvedValue({
        reconciliationPolicy: 'EXTERNAL_RECONCILIATION_REQUIRED',
      }),
    };
    prisma.financialTransaction.count
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(3);
    const requiredReport = await service.getFinancialIntegrityReport(accountId);
    expect(requiredReport.isHealthy).toBe(true);
    expect(requiredReport.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'EXTERNAL_RECONCILIATION_REQUIRED',
          severity: 'WARNING',
        }),
      ]),
    );
  });
});
