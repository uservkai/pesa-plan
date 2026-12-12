import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AccountStatus,
  AccountType,
  ExternalTransactionReconStatus,
  Prisma,
  ReconciliationMatchStatus,
  ReconciliationMatchType,
  ReconciliationSessionStatus,
  StatementFileFormat,
  StatementImportStatus,
  StatementSourceType,
  StorageProvider,
  TransactionDirection,
  VerificationStatus,
} from '@prisma/client';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { ActiveAccountContext } from '../rbac/rbac.service';
import { StorageService } from '../storage/storage.service';
import { ReconciliationService } from './reconciliation.service';

describe('ReconciliationService', () => {
  const accountId = '11111111-1111-4111-8111-111111111111';
  const groupId = 'grp-1';
  const actorUserId = 'user-1';

  let service: ReconciliationService;
  let tmpStorageDir: string;
  let prisma: {
    externalStatement: { findUnique: jest.Mock; findFirst: jest.Mock; findMany: jest.Mock; create: jest.Mock; update: jest.Mock };
    externalStatementTransaction: { findMany: jest.Mock; findFirst: jest.Mock; createMany: jest.Mock; update: jest.Mock };
    uploadedFile: { create: jest.Mock };
    reconciliationSession: { findMany: jest.Mock; findFirst: jest.Mock; create: jest.Mock; update: jest.Mock };
    reconciliationMatch: { findFirst: jest.Mock; create: jest.Mock; update: jest.Mock };
    financialTransaction: { findMany: jest.Mock; findFirst: jest.Mock; update: jest.Mock };
    $transaction: jest.Mock;
  };
  let auditService: { log: jest.Mock };
  let configService: { get: jest.Mock };
  let storageService: StorageService;

  const activeCtx: ActiveAccountContext = {
    membershipId: 'am-1',
    accountId,
    groupId,
    accountStatus: AccountStatus.ACTIVE,
    accountType: AccountType.FUNDRAISING,
    currency: 'KES',
    roleId: 'r-1',
    roleCode: 'TREASURER',
    roleName: 'Treasurer',
    permissions: ['VIEW_ACCOUNT', 'RECONCILE_TRANSACTIONS', 'EXPORT_REPORTS'],
  };

  beforeEach(async () => {
    tmpStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pesa-recon-test-'));
    prisma = {
      externalStatement: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      externalStatementTransaction: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        createMany: jest.fn(),
        update: jest.fn(),
      },
      uploadedFile: { create: jest.fn() },
      reconciliationSession: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      reconciliationMatch: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
      financialTransaction: { findMany: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(prisma)),
    };
    auditService = { log: jest.fn().mockResolvedValue(undefined) };
    configService = {
      get: jest.fn((key: string, fallback?: unknown) => {
        if (key === 'storage.provider') return 'local';
        if (key === 'storage.localDir') return tmpStorageDir;
        if (key === 'storage.maxFileSizeBytes') return 10 * 1024 * 1024;
        return fallback;
      }),
    };
    storageService = new StorageService(configService as unknown as ConfigService);

    service = new ReconciliationService(
      prisma as unknown as PrismaService,
      auditService as unknown as AuditService,
      configService as unknown as ConfigService,
      storageService,
    );
  });

  afterEach(async () => {
    await fs.rm(tmpStorageDir, { recursive: true, force: true });
  });

  it('uploads, previews, flags duplicate entries, and blocks duplicate statement file hash', async () => {
    const csv =
      'Completion Time,Receipt No.,Details,Paid In,Withdrawn\n' +
      '2026-12-05T10:00:00Z,REF-001,Contribution,5000.00,\n' +
      '2026-12-05T10:00:00Z,REF-001,Contribution,5000.00,\n';
    const file = {
      originalname: 'mpesa.csv',
      mimetype: 'text/csv',
      size: Buffer.byteLength(csv),
      buffer: Buffer.from(csv, 'utf8'),
    };

    prisma.externalStatement.findUnique.mockResolvedValueOnce(null);
    prisma.externalStatementTransaction.findMany.mockResolvedValue([]);
    prisma.uploadedFile.create.mockResolvedValue({ id: 'uf-1', originalName: 'mpesa.csv' });
    prisma.externalStatement.create.mockResolvedValue({
      id: 'stmt-1',
      status: StatementImportStatus.PREVIEWED,
      uploadedFile: { id: 'uf-1', originalName: 'mpesa.csv', sizeBytes: file.size },
    });

    const preview = await service.uploadStatement(accountId, actorUserId, activeCtx, file, {
      sourceType: StatementSourceType.MPESA,
    });

    expect(preview.validRowCount).toBe(2);
    expect(preview.duplicateCount).toBe(1);
    expect(preview.previewRows[1].isDuplicateFlag).toBe(true);
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'STATEMENT_UPLOADED' }),
      prisma,
    );

    // Duplicate file upload blocked
    prisma.externalStatement.findUnique.mockResolvedValueOnce({ id: 'stmt-1' });
    await expect(
      service.uploadStatement(accountId, actorUserId, activeCtx, file, {
        sourceType: StatementSourceType.MPESA,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('auto-matches exact reference and amount/date entries as SUGGESTED and detects amount discrepancies', async () => {
    prisma.externalStatement.findFirst.mockResolvedValue({
      id: 'stmt-1',
      financialAccountId: accountId,
      status: StatementImportStatus.IMPORTED,
      openingBalance: new Prisma.Decimal('0.0000'),
      closingBalance: new Prisma.Decimal('8000.0000'),
    });
    prisma.reconciliationSession.create.mockResolvedValue({ id: 'sess-1' });

    const extRows = [
      {
        id: 'ext-1',
        rowNumber: 2,
        transactionDate: new Date('2026-12-05T10:00:00Z'),
        reference: 'REF-100',
        description: 'Exact ref match',
        amount: new Prisma.Decimal('5000.0000'),
        direction: TransactionDirection.INFLOW,
        isDuplicateFlag: false,
        reconciliationStatus: ExternalTransactionReconStatus.UNMATCHED,
      },
      {
        id: 'ext-2',
        rowNumber: 3,
        transactionDate: new Date('2026-12-06T10:00:00Z'),
        reference: 'REF-DIFF',
        description: 'Amount discrepancy row',
        amount: new Prisma.Decimal('3000.0000'),
        direction: TransactionDirection.INFLOW,
        isDuplicateFlag: false,
        reconciliationStatus: ExternalTransactionReconStatus.UNMATCHED,
      },
    ];
    const internalTxs = [
      {
        id: 'int-1',
        transactionNumber: 'TXN-1',
        category: 'CONTRIBUTION',
        amount: new Prisma.Decimal('5000.0000'),
        externalReference: 'REF-100',
        description: 'Harambee receipt',
        transactionDate: new Date('2026-12-05T10:00:00Z'),
        verificationStatus: VerificationStatus.RECORDED,
        journalEntries: [
          {
            lines: [
              {
                debitAmount: new Prisma.Decimal('5000.0000'),
                creditAmount: new Prisma.Decimal('0.0000'),
                ledgerAccount: { code: '1100' },
              },
            ],
          },
        ],
      },
      {
        id: 'int-2',
        transactionNumber: 'TXN-2',
        category: 'CONTRIBUTION',
        amount: new Prisma.Decimal('2500.0000'),
        externalReference: 'REF-DIFF',
        description: 'Mismatched amount tx',
        transactionDate: new Date('2026-12-06T10:00:00Z'),
        verificationStatus: VerificationStatus.RECORDED,
        journalEntries: [
          {
            lines: [
              {
                debitAmount: new Prisma.Decimal('2500.0000'),
                creditAmount: new Prisma.Decimal('0.0000'),
                ledgerAccount: { code: '1100' },
              },
            ],
          },
        ],
      },
    ];

    prisma.externalStatementTransaction.findMany
      .mockResolvedValueOnce(extRows)
      .mockResolvedValueOnce([
        { ...extRows[0], reconciliationStatus: ExternalTransactionReconStatus.SUGGESTED },
        extRows[1],
      ]);
    prisma.financialTransaction.findMany.mockResolvedValue(internalTxs);
    prisma.reconciliationSession.findFirst.mockResolvedValue({
      id: 'sess-1',
      status: ReconciliationSessionStatus.NOT_RECONCILED,
      periodStart: new Date('2026-12-01T00:00:00Z'),
      periodEnd: new Date('2026-12-31T23:59:59Z'),
      statementId: 'stmt-1',
      matches: [
        {
          id: 'm-1',
          externalTransactionId: 'ext-1',
          internalTransactionId: 'int-1',
          matchType: ReconciliationMatchType.EXACT_REFERENCE,
          status: ReconciliationMatchStatus.SUGGESTED,
          matchedAmount: new Prisma.Decimal('5000.0000'),
          externalTransaction: extRows[0],
          internalTransaction: internalTxs[0],
        },
      ],
    });

    const detail = await service.createSession(accountId, actorUserId, activeCtx, {
      statementId: 'stmt-1',
      periodStart: '2026-12-01T00:00:00.000Z',
      periodEnd: '2026-12-31T23:59:59.000Z',
    });

    expect(prisma.reconciliationMatch.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        externalTransactionId: 'ext-1',
        internalTransactionId: 'int-1',
        matchType: ReconciliationMatchType.EXACT_REFERENCE,
        status: ReconciliationMatchStatus.SUGGESTED,
      }),
    });
    expect(detail.discrepancies).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'AMOUNT_DISCREPANCY',
          externalTransactionId: 'ext-2',
          internalTransactionId: 'int-2',
        }),
      ]),
    );
  });

  it('prevents duplicate matching of an already matched external transaction and enforces cross-account isolation', async () => {
    prisma.reconciliationSession.findFirst.mockResolvedValueOnce({ id: 'sess-1' });
    prisma.externalStatementTransaction.findFirst.mockResolvedValueOnce({
      id: 'ext-1',
      amount: new Prisma.Decimal('1000.0000'),
      reconciliationStatus: ExternalTransactionReconStatus.MATCHED,
    });
    prisma.financialTransaction.findFirst.mockResolvedValueOnce({
      id: 'int-1',
      status: 'POSTED',
    });
    prisma.reconciliationMatch.findFirst.mockResolvedValueOnce({ id: 'm-existing' });

    await expect(
      service.createManualMatch(accountId, 'sess-1', actorUserId, activeCtx, {
        externalTransactionId: 'ext-1',
        internalTransactionId: 'int-1',
      }),
    ).rejects.toThrow(ConflictException);

    // Cross-account access: statement not in accountId
    prisma.externalStatement.findFirst.mockResolvedValueOnce(null);
    await expect(service.getStatementDetail('other-acct', 'stmt-1')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('blocks marking session RECONCILED while unresolved items remain, and allows PARTIALLY_RECONCILED', async () => {
    prisma.reconciliationSession.findFirst.mockResolvedValue({
      id: 'sess-1',
      financialAccountId: accountId,
      statementId: 'stmt-1',
      periodStart: new Date('2026-12-01T00:00:00Z'),
      periodEnd: new Date('2026-12-31T23:59:59Z'),
      status: ReconciliationSessionStatus.PARTIALLY_RECONCILED,
      matches: [],
    });
    prisma.externalStatementTransaction.findMany.mockResolvedValue([
      {
        id: 'ext-unmatched',
        rowNumber: 2,
        transactionDate: new Date('2026-12-05T10:00:00Z'),
        reference: 'REF-999',
        description: 'Unmatched',
        amount: new Prisma.Decimal('1000.0000'),
        direction: TransactionDirection.INFLOW,
        isDuplicateFlag: false,
        reconciliationStatus: ExternalTransactionReconStatus.UNMATCHED,
      },
    ]);
    prisma.financialTransaction.findMany.mockResolvedValue([]);

    await expect(
      service.completeSession(accountId, 'sess-1', actorUserId, activeCtx, {
        status: ReconciliationSessionStatus.RECONCILED,
      }),
    ).rejects.toThrow(BadRequestException);

    prisma.reconciliationSession.update.mockResolvedValue({
      id: 'sess-1',
      status: ReconciliationSessionStatus.PARTIALLY_RECONCILED,
    });
    const partial = await service.completeSession(accountId, 'sess-1', actorUserId, activeCtx, {
      status: ReconciliationSessionStatus.PARTIALLY_RECONCILED,
      notes: 'Investigating REF-999',
    });
    expect(partial.status).toBe(ReconciliationSessionStatus.PARTIALLY_RECONCILED);
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'RECONCILIATION_SESSION_COMPLETED' }),
      prisma,
    );
  });

  it('confirms statement import and blocks re-importing an already imported statement', async () => {
    const csv =
      'Completion Time,Receipt No.,Details,Paid In,Withdrawn\n' +
      '2026-12-05T10:00:00Z,REF-010,Member deposit,2000.00,\n';
    const relKey = path.join('statements', accountId, 'stmt-import.csv');
    const fullPath = path.resolve(tmpStorageDir, relKey);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, Buffer.from(csv, 'utf8'));

    prisma.externalStatement.findFirst.mockResolvedValueOnce({
      id: 'stmt-1',
      financialAccountId: accountId,
      fileFormat: StatementFileFormat.CSV,
      sourceType: StatementSourceType.MPESA,
      status: StatementImportStatus.PREVIEWED,
      columnMapping: null,
      openingBalance: null,
      closingBalance: null,
      uploadedFile: { storageKey: relKey },
    });
    prisma.externalStatementTransaction.findMany.mockResolvedValueOnce([]);
    prisma.externalStatementTransaction.createMany.mockResolvedValueOnce({ count: 1 });
    prisma.externalStatement.update.mockResolvedValueOnce({
      id: 'stmt-1',
      status: StatementImportStatus.IMPORTED,
    });

    const imported = await service.confirmImport(accountId, 'stmt-1', actorUserId, activeCtx, {});
    expect(imported.status).toBe(StatementImportStatus.IMPORTED);
    expect(prisma.externalStatementTransaction.createMany).toHaveBeenCalledTimes(1);

    prisma.externalStatement.findFirst.mockResolvedValueOnce({
      id: 'stmt-1',
      status: StatementImportStatus.IMPORTED,
      uploadedFile: { storageKey: relKey },
    });
    await expect(
      service.confirmImport(accountId, 'stmt-1', actorUserId, activeCtx, {}),
    ).rejects.toThrow(ConflictException);
  });

  it('prevents matching one internal ledger transaction to multiple external entries and supports reversing a confirmed match', async () => {
    // Prevent duplicate internal transaction match
    prisma.reconciliationSession.findFirst.mockResolvedValueOnce({ id: 'sess-1' });
    prisma.externalStatementTransaction.findFirst.mockResolvedValueOnce({
      id: 'ext-2',
      amount: new Prisma.Decimal('1000.0000'),
      reconciliationStatus: ExternalTransactionReconStatus.UNMATCHED,
    });
    prisma.financialTransaction.findFirst.mockResolvedValueOnce({
      id: 'int-1',
      status: 'POSTED',
    });
    prisma.reconciliationMatch.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'm-existing-int' });

    await expect(
      service.createManualMatch(accountId, 'sess-1', actorUserId, activeCtx, {
        externalTransactionId: 'ext-2',
        internalTransactionId: 'int-1',
      }),
    ).rejects.toThrow(ConflictException);

    // Idempotent decideMatch when status already matches
    const existingMatch = {
      id: 'm-1',
      sessionId: 'sess-1',
      externalTransactionId: 'ext-1',
      internalTransactionId: 'int-1',
      status: ReconciliationMatchStatus.CONFIRMED,
    };
    prisma.reconciliationMatch.findFirst.mockResolvedValueOnce(existingMatch);
    const idempotent = await service.decideMatch(
      accountId,
      'sess-1',
      'm-1',
      actorUserId,
      activeCtx,
      { decision: 'CONFIRMED' },
    );
    expect(idempotent).toBe(existingMatch);
    expect(prisma.reconciliationMatch.update).not.toHaveBeenCalled();

    // Reverse a CONFIRMED match -> resets internalTransaction verificationStatus to RECORDED
    prisma.reconciliationMatch.findFirst
      .mockResolvedValueOnce(existingMatch)
      .mockResolvedValueOnce(null);
    prisma.reconciliationMatch.update.mockResolvedValueOnce({
      ...existingMatch,
      status: ReconciliationMatchStatus.REJECTED,
    });

    const reversed = await service.decideMatch(
      accountId,
      'sess-1',
      'm-1',
      actorUserId,
      activeCtx,
      { decision: 'REJECTED', reason: 'Wrong receipt' },
    );
    expect(reversed.status).toBe(ReconciliationMatchStatus.REJECTED);
    expect(prisma.financialTransaction.update).toHaveBeenCalledWith({
      where: { id: 'int-1' },
      data: { verificationStatus: VerificationStatus.RECORDED },
    });
  });

  it('flags external discrepancies and exports reconciliation report CSV', async () => {
    prisma.reconciliationSession.findFirst.mockResolvedValueOnce({ id: 'sess-1' });
    prisma.externalStatementTransaction.findFirst.mockResolvedValueOnce({ id: 'ext-2' });
    prisma.externalStatementTransaction.update.mockResolvedValueOnce({
      id: 'ext-2',
      reconciliationStatus: ExternalTransactionReconStatus.DISPUTED,
    });

    const disputed = await service.flagExternalDiscrepancy(
      accountId,
      'sess-1',
      'ext-2',
      actorUserId,
      activeCtx,
      { reason: 'Unexplained bank fee' },
    );
    expect(disputed.reconciliationStatus).toBe(ExternalTransactionReconStatus.DISPUTED);

    prisma.reconciliationSession.findFirst.mockResolvedValueOnce({
      id: 'sess-1',
      status: ReconciliationSessionStatus.PARTIALLY_RECONCILED,
      periodStart: new Date('2026-12-01T00:00:00Z'),
      periodEnd: new Date('2026-12-31T23:59:59Z'),
      statementId: 'stmt-1',
      matches: [],
    });
    prisma.externalStatementTransaction.findMany.mockResolvedValueOnce([]);
    prisma.financialTransaction.findMany.mockResolvedValueOnce([]);

    const csv = await service.exportSessionReportCsv(accountId, 'sess-1');
    expect(csv).toContain('SECTION,KEY_OR_DATE,REFERENCE,DESCRIPTION,DIRECTION,AMOUNT,STATUS');
    expect(csv).toContain('PARTIALLY_RECONCILED');
  });

  it('stores statement in private S3/R2 storage with unpredictable key and supports authorized download', async () => {
    const csv =
      'Completion Time,Receipt No.,Details,Paid In,Withdrawn\n' +
      '2026-12-05T10:00:00Z,REF-R2-1,Contribution,2500.00,\n';
    const file = {
      originalname: 'my-secret-statement.csv',
      mimetype: 'text/csv',
      size: Buffer.byteLength(csv),
      buffer: Buffer.from(csv, 'utf8'),
    };

    const putSpy = jest
      .spyOn(storageService, 'putObject')
      .mockImplementation(async ({ key }) => ({ provider: StorageProvider.S3, key }));
    const getSpy = jest
      .spyOn(storageService, 'getObject')
      .mockResolvedValue(Buffer.from(csv, 'utf8'));

    prisma.externalStatement.findUnique.mockResolvedValueOnce(null);
    prisma.externalStatementTransaction.findMany.mockResolvedValueOnce([]);
    prisma.uploadedFile.create.mockResolvedValueOnce({ id: 'uf-r2', originalName: file.originalname });
    prisma.externalStatement.create.mockResolvedValueOnce({
      id: 'stmt-r2',
      status: StatementImportStatus.PREVIEWED,
      uploadedFile: { id: 'uf-r2', originalName: file.originalname, sizeBytes: file.size },
    });

    const preview = await service.uploadStatement(accountId, actorUserId, activeCtx, file, {
      sourceType: StatementSourceType.MPESA,
    });

    expect(putSpy).toHaveBeenCalledTimes(1);
    const putArgs = putSpy.mock.calls[0][0];
    expect(putArgs.key).toMatch(new RegExp(`^statements/${accountId}/[0-9a-f-]{36}\\.csv$`));
    expect(putArgs.key).not.toContain('my-secret-statement');
    expect(prisma.uploadedFile.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          storageProvider: StorageProvider.S3,
          storageKey: putArgs.key,
          isConfidential: true,
        }),
      }),
    );
    expect(JSON.stringify(preview)).not.toContain(putArgs.key);

    prisma.externalStatement.findFirst.mockResolvedValueOnce({
      id: 'stmt-r2',
      financialAccountId: accountId,
      uploadedFile: {
        storageKey: putArgs.key,
        storageProvider: StorageProvider.S3,
        originalName: file.originalname,
        mimeType: 'text/csv',
      },
    });
    const downloaded = await service.downloadStatementFile(accountId, 'stmt-r2');
    expect(getSpy).toHaveBeenCalledWith({
      key: putArgs.key,
      provider: StorageProvider.S3,
    });
    expect(downloaded.buffer.toString('utf8')).toBe(csv);
    expect(downloaded.fileName).toBe(file.originalname);
  });

  it('rejects oversized and invalid statement files before touching storage', async () => {
    const putSpy = jest.spyOn(storageService, 'putObject');

    await expect(
      service.uploadStatement(
        accountId,
        actorUserId,
        activeCtx,
        {
          originalname: 'huge.csv',
          mimetype: 'text/csv',
          size: 10 * 1024 * 1024 + 1,
          buffer: Buffer.from('a'),
        },
        { sourceType: StatementSourceType.MPESA },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.uploadStatement(
        accountId,
        actorUserId,
        activeCtx,
        {
          originalname: 'malware.exe',
          mimetype: 'application/octet-stream',
          size: 12,
          buffer: Buffer.from('MZ-not-csv'),
        },
        { sourceType: StatementSourceType.MPESA },
      ),
    ).rejects.toThrow(BadRequestException);

    expect(putSpy).not.toHaveBeenCalled();
  });

  it('does not create DB records if R2 upload fails, and cleans up R2 object if DB transaction fails', async () => {
    const csv =
      'Completion Time,Receipt No.,Details,Paid In,Withdrawn\n' +
      '2026-12-05T10:00:00Z,REF-ERR-1,Contribution,1000.00,\n';
    const file = {
      originalname: 'statement.csv',
      mimetype: 'text/csv',
      size: Buffer.byteLength(csv),
      buffer: Buffer.from(csv, 'utf8'),
    };

    // Case 1: R2 upload fails -> DB transaction never runs
    prisma.externalStatement.findUnique.mockResolvedValueOnce(null);
    prisma.externalStatementTransaction.findMany.mockResolvedValueOnce([]);
    jest.spyOn(storageService, 'putObject').mockRejectedValueOnce(new Error('R2 unavailable'));

    await expect(
      service.uploadStatement(accountId, actorUserId, activeCtx, file, {
        sourceType: StatementSourceType.MPESA,
      }),
    ).rejects.toThrow('R2 unavailable');
    expect(prisma.$transaction).not.toHaveBeenCalled();

    // Case 2: R2 upload succeeds, DB transaction fails -> orphan cleanup runs
    prisma.externalStatement.findUnique.mockResolvedValueOnce(null);
    prisma.externalStatementTransaction.findMany.mockResolvedValueOnce([]);
    jest
      .spyOn(storageService, 'putObject')
      .mockResolvedValueOnce({ provider: StorageProvider.S3, key: 'statements/acc/orphan.csv' });
    const cleanupSpy = jest
      .spyOn(storageService, 'deleteObjectQuietly')
      .mockResolvedValueOnce(true);
    prisma.$transaction.mockRejectedValueOnce(new Error('DB write failed'));

    await expect(
      service.uploadStatement(accountId, actorUserId, activeCtx, file, {
        sourceType: StatementSourceType.MPESA,
      }),
    ).rejects.toThrow('DB write failed');
    expect(cleanupSpy).toHaveBeenCalledWith({
      key: 'statements/acc/orphan.csv',
      provider: StorageProvider.S3,
    });
  });

  it('propagates NotFoundException when stored R2 object is missing on download', async () => {
    prisma.externalStatement.findFirst.mockResolvedValueOnce({
      id: 'stmt-missing',
      financialAccountId: accountId,
      uploadedFile: {
        storageKey: 'statements/acc/missing.csv',
        storageProvider: StorageProvider.S3,
        originalName: 'missing.csv',
        mimeType: 'text/csv',
      },
    });
    jest
      .spyOn(storageService, 'getObject')
      .mockRejectedValueOnce(new NotFoundException('Stored statement file could not be located.'));

    await expect(service.downloadStatementFile(accountId, 'stmt-missing')).rejects.toThrow(
      NotFoundException,
    );
  });
});
