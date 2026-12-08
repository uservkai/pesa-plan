import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AccountStatus,
  ExternalTransactionReconStatus,
  Prisma,
  ReconciliationMatchStatus,
  ReconciliationMatchType,
  ReconciliationSessionStatus,
  StatementImportStatus,
  StorageProvider,
  TransactionDirection,
  TransactionStatus,
  VerificationStatus,
} from '@prisma/client';
import Decimal from 'decimal.js';
import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { AuditService } from '../audit/audit.service';
import { formatMoneyString, toDecimal } from '../common/money/money.util';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { ActiveAccountContext } from '../rbac/rbac.service';
import {
  CompleteReconciliationDto,
  ConfirmImportDto,
  CreateReconciliationSessionDto,
  DecideMatchDto,
  DisputeExternalDto,
  ManualMatchDto,
  UploadStatementDto,
} from './dto/reconciliation.dto';
import {
  ColumnMapping,
  detectFileFormat,
  parseStatementBuffer,
} from './statement-parser.util';

const CASH_ASSET_CODES = new Set(['1000', '1100']);
const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

@Injectable()
export class ReconciliationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly configService: ConfigService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  private ensureAccountActive(context: ActiveAccountContext) {
    if (context.accountStatus !== AccountStatus.ACTIVE) {
      throw new BadRequestException(
        `Financial account must be ACTIVE for reconciliation modifications (current status: ${context.accountStatus}).`,
      );
    }
  }

  // ==========================================================================
  // STATEMENT UPLOAD, PREVIEW, IMPORT & SECURE DOWNLOAD
  // ==========================================================================

  async uploadStatement(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    file: { originalname: string; mimetype: string; size: number; buffer: Buffer },
    dto: UploadStatementDto,
  ) {
    this.ensureAccountActive(context);
    if (!file || !file.buffer || file.buffer.length === 0) {
      throw new BadRequestException('A non-empty CSV or XLSX statement file is required.');
    }

    const maxBytes = this.configService.get<number>('storage.maxFileSizeBytes', 10485760);
    if (file.size > maxBytes) {
      throw new BadRequestException(
        `Statement file exceeds maximum allowed size of ${maxBytes} bytes.`,
      );
    }

    const format = detectFileFormat(file.originalname, file.buffer);
    const fileHash = createHash('sha256').update(file.buffer).digest('hex');

    const duplicateFile = await this.prisma.externalStatement.findUnique({
      where: {
        financialAccountId_fileHash: {
          financialAccountId: accountId,
          fileHash,
        },
      },
    });
    if (duplicateFile) {
      throw new ConflictException(
        'This exact statement file has already been uploaded for this financial account.',
      );
    }

    const mapping = this.parseColumnMappingJson(dto.columnMapping);
    const parsed = parseStatementBuffer(file.buffer, format, dto.sourceType, mapping);

    const existingRows = await this.prisma.externalStatementTransaction.findMany({
      where: { statement: { financialAccountId: accountId } },
      select: { transactionDate: true, reference: true, amount: true, direction: true },
    });
    const duplicateKeys = new Set(
      existingRows.map((r) =>
        this.buildEntryFingerprint(
          r.transactionDate,
          r.reference,
          toDecimal(r.amount.toString()),
          r.direction,
        ),
      ),
    );

    const seenInFile = new Set<string>();
    const previewRows = parsed.rows.map((row) => {
      const fp = this.buildEntryFingerprint(
        row.transactionDate,
        row.reference,
        row.amount,
        row.direction,
      );
      const isDuplicate = duplicateKeys.has(fp) || seenInFile.has(fp);
      seenInFile.add(fp);
      return {
        rowNumber: row.rowNumber,
        transactionDate: row.transactionDate.toISOString(),
        reference: row.reference,
        description: row.description,
        amount: formatMoneyString(row.amount),
        direction: row.direction,
        isDuplicateFlag: isDuplicate,
      };
    });

    const storageKey = await this.storePrivateFile(accountId, file.originalname, file.buffer);

    const openingBalance =
      dto.openingBalance !== undefined
        ? new Prisma.Decimal(toDecimal(dto.openingBalance).toFixed(4))
        : null;
    const closingBalance =
      dto.closingBalance !== undefined
        ? new Prisma.Decimal(toDecimal(dto.closingBalance).toFixed(4))
        : null;

    const statement = await this.prisma.$transaction(
      async (tx) => {
        const uploadedFile = await tx.uploadedFile.create({
          data: {
            groupId: context.groupId,
            financialAccountId: accountId,
            uploadedById: actorUserId,
            originalName: file.originalname.slice(0, 255),
            storageProvider: StorageProvider.LOCAL,
            storageKey,
            mimeType: file.mimetype || (format === 'CSV' ? 'text/csv' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
            sizeBytes: file.size,
            checksumSha256: fileHash,
            isConfidential: true,
          },
        });

        const createdStmt = await tx.externalStatement.create({
          data: {
            financialAccountId: accountId,
            uploadedFileId: uploadedFile.id,
            sourceType: dto.sourceType,
            fileFormat: format,
            fileHash,
            columnMapping: (mapping ?? Prisma.JsonNull) as Prisma.InputJsonValue,
            openingBalance,
            closingBalance,
            importedById: actorUserId,
            status:
              parsed.rows.length > 0
                ? StatementImportStatus.PREVIEWED
                : StatementImportStatus.FAILED,
          },
          include: {
            uploadedFile: { select: { id: true, originalName: true, sizeBytes: true } },
            importedBy: { select: { id: true, fullName: true, email: true } },
          },
        });

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'STATEMENT_UPLOADED',
            resourceType: 'ExternalStatement',
            resourceId: createdStmt.id,
            newValues: {
              originalName: file.originalname,
              sourceType: dto.sourceType,
              fileFormat: format,
              validRows: parsed.rows.length,
              errorRows: parsed.errors.length,
            },
          },
          tx,
        );

        return createdStmt;
      },
      { maxWait: 10000, timeout: 20000 },
    );

    return {
      statement,
      detectedHeaders: parsed.headers,
      validRowCount: parsed.rows.length,
      errorCount: parsed.errors.length,
      duplicateCount: previewRows.filter((r) => r.isDuplicateFlag).length,
      validationErrors: parsed.errors,
      previewRows,
    };
  }

  async confirmImport(
    accountId: string,
    statementId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: ConfirmImportDto,
  ) {
    this.ensureAccountActive(context);
    const statement = await this.prisma.externalStatement.findFirst({
      where: { id: statementId, financialAccountId: accountId },
      include: { uploadedFile: true },
    });
    if (!statement) {
      throw new NotFoundException('External statement not found.');
    }
    if (statement.status === StatementImportStatus.IMPORTED) {
      throw new ConflictException('Statement has already been imported.');
    }

    const buffer = await this.readPrivateFile(statement.uploadedFile.storageKey);
    const mapping =
      this.parseColumnMappingJson(dto.columnMapping) ??
      (statement.columnMapping as ColumnMapping | undefined) ??
      undefined;
    const parsed = parseStatementBuffer(buffer, statement.fileFormat, statement.sourceType, mapping);

    if (parsed.rows.length === 0) {
      throw new BadRequestException(
        `No valid transaction rows found to import. Errors: ${parsed.errors.map((e) => `Row ${e.rowNumber}: ${e.message}`).join('; ')}`,
      );
    }

    const existingRows = await this.prisma.externalStatementTransaction.findMany({
      where: { statement: { financialAccountId: accountId } },
      select: { transactionDate: true, reference: true, amount: true, direction: true },
    });
    const duplicateKeys = new Set(
      existingRows.map((r) =>
        this.buildEntryFingerprint(
          r.transactionDate,
          r.reference,
          toDecimal(r.amount.toString()),
          r.direction,
        ),
      ),
    );
    const seenInFile = new Set<string>();

    const txRows = parsed.rows.map((row) => {
      const fp = this.buildEntryFingerprint(
        row.transactionDate,
        row.reference,
        row.amount,
        row.direction,
      );
      const isDuplicate = duplicateKeys.has(fp) || seenInFile.has(fp);
      seenInFile.add(fp);

      return {
        statementId: statement.id,
        rowNumber: row.rowNumber,
        transactionDate: row.transactionDate,
        reference: row.reference,
        description: row.description,
        amount: new Prisma.Decimal(row.amount.toFixed(4)),
        direction: row.direction,
        rawRow: row.rawRow as Prisma.InputJsonValue,
        isDuplicateFlag: isDuplicate,
        reconciliationStatus: ExternalTransactionReconStatus.UNMATCHED,
      };
    });

    const openingBalance =
      dto.openingBalance !== undefined
        ? new Prisma.Decimal(toDecimal(dto.openingBalance).toFixed(4))
        : statement.openingBalance;
    const closingBalance =
      dto.closingBalance !== undefined
        ? new Prisma.Decimal(toDecimal(dto.closingBalance).toFixed(4))
        : statement.closingBalance;

    return this.prisma.$transaction(
      async (tx) => {
        await tx.externalStatementTransaction.createMany({ data: txRows });

        const updated = await tx.externalStatement.update({
          where: { id: statement.id },
          data: {
            status: StatementImportStatus.IMPORTED,
            importedAt: new Date(),
            openingBalance,
            closingBalance,
            ...(mapping ? { columnMapping: mapping as unknown as Prisma.InputJsonValue } : {}),
          },
          include: {
            uploadedFile: { select: { id: true, originalName: true, sizeBytes: true } },
            importedBy: { select: { id: true, fullName: true, email: true } },
            _count: { select: { transactions: true } },
          },
        });

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'STATEMENT_IMPORTED',
            resourceType: 'ExternalStatement',
            resourceId: statement.id,
            newValues: {
              importedRows: txRows.length,
              duplicateFlaggedRows: txRows.filter((r) => r.isDuplicateFlag).length,
            },
          },
          tx,
        );

        return updated;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async listStatements(accountId: string) {
    return this.prisma.externalStatement.findMany({
      where: { financialAccountId: accountId },
      include: {
        uploadedFile: { select: { id: true, originalName: true, sizeBytes: true, mimeType: true } },
        importedBy: { select: { id: true, fullName: true, email: true } },
        _count: { select: { transactions: true, sessions: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getStatementDetail(accountId: string, statementId: string) {
    const stmt = await this.prisma.externalStatement.findFirst({
      where: { id: statementId, financialAccountId: accountId },
      include: {
        uploadedFile: { select: { id: true, originalName: true, sizeBytes: true, mimeType: true } },
        importedBy: { select: { id: true, fullName: true, email: true } },
        transactions: { orderBy: { rowNumber: 'asc' } },
      },
    });
    if (!stmt) {
      throw new NotFoundException('External statement not found.');
    }
    return stmt;
  }

  async downloadStatementFile(accountId: string, statementId: string) {
    const stmt = await this.prisma.externalStatement.findFirst({
      where: { id: statementId, financialAccountId: accountId },
      include: { uploadedFile: true },
    });
    if (!stmt) {
      throw new NotFoundException('External statement not found.');
    }
    const buffer = await this.readPrivateFile(stmt.uploadedFile.storageKey);
    return {
      buffer,
      fileName: stmt.uploadedFile.originalName,
      mimeType: stmt.uploadedFile.mimeType,
    };
  }

  // ==========================================================================
  // RECONCILIATION SESSIONS & AUTOMATED MATCHING
  // ==========================================================================

  async listSessions(accountId: string) {
    return this.prisma.reconciliationSession.findMany({
      where: { financialAccountId: accountId },
      include: {
        statement: {
          select: {
            id: true,
            sourceType: true,
            fileFormat: true,
            uploadedFile: { select: { originalName: true } },
          },
        },
        createdBy: { select: { id: true, fullName: true } },
        completedBy: { select: { id: true, fullName: true } },
        _count: { select: { matches: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createSession(
    accountId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: CreateReconciliationSessionDto,
  ) {
    this.ensureAccountActive(context);
    const periodStart = new Date(dto.periodStart);
    const periodEnd = new Date(dto.periodEnd);
    if (periodEnd < periodStart) {
      throw new BadRequestException('periodEnd cannot be earlier than periodStart.');
    }

    let statement = null;
    if (dto.statementId) {
      statement = await this.prisma.externalStatement.findFirst({
        where: { id: dto.statementId, financialAccountId: accountId },
      });
      if (!statement) {
        throw new NotFoundException('Linked external statement not found in this account.');
      }
      if (statement.status !== StatementImportStatus.IMPORTED) {
        throw new BadRequestException('Statement must be imported before starting reconciliation.');
      }
    }

    const openingExt =
      dto.openingExternalBalance !== undefined
        ? new Prisma.Decimal(toDecimal(dto.openingExternalBalance).toFixed(4))
        : statement?.openingBalance ?? null;
    const closingExt =
      dto.closingExternalBalance !== undefined
        ? new Prisma.Decimal(toDecimal(dto.closingExternalBalance).toFixed(4))
        : statement?.closingBalance ?? null;

    return this.prisma.$transaction(
      async (tx) => {
        const session = await tx.reconciliationSession.create({
          data: {
            financialAccountId: accountId,
            statementId: dto.statementId ?? null,
            periodStart,
            periodEnd,
            openingExternalBalance: openingExt,
            closingExternalBalance: closingExt,
            status: ReconciliationSessionStatus.NOT_RECONCILED,
            createdById: actorUserId,
            notes: dto.notes?.trim() || null,
          },
        });

        await this.runAutoMatchingInTx(tx, accountId, session.id, dto.statementId ?? null, periodStart, periodEnd);

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'RECONCILIATION_SESSION_CREATED',
            resourceType: 'ReconciliationSession',
            resourceId: session.id,
            newValues: {
              statementId: dto.statementId ?? null,
              periodStart: periodStart.toISOString(),
              periodEnd: periodEnd.toISOString(),
            },
          },
          tx,
        );

        return this.buildSessionDetail(tx, accountId, session.id);
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async getSessionDetail(accountId: string, sessionId: string) {
    return this.buildSessionDetail(this.prisma, accountId, sessionId);
  }

  // ==========================================================================
  // MATCHING & DISCREPANCY MANAGEMENT
  // ==========================================================================

  async createManualMatch(
    accountId: string,
    sessionId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: ManualMatchDto,
  ) {
    this.ensureAccountActive(context);
    const [session, extTx, intTx] = await Promise.all([
      this.prisma.reconciliationSession.findFirst({
        where: { id: sessionId, financialAccountId: accountId },
      }),
      this.prisma.externalStatementTransaction.findFirst({
        where: { id: dto.externalTransactionId, statement: { financialAccountId: accountId } },
      }),
      this.prisma.financialTransaction.findFirst({
        where: { id: dto.internalTransactionId, financialAccountId: accountId },
      }),
    ]);

    if (!session) throw new NotFoundException('Reconciliation session not found.');
    if (!extTx) throw new NotFoundException('External statement transaction not found in this account.');
    if (!intTx) throw new NotFoundException('Internal ledger transaction not found in this account.');
    if (intTx.status !== TransactionStatus.POSTED) {
      throw new BadRequestException('Only POSTED ledger transactions can be reconciled.');
    }

    const [existingConfirmedExt, existingConfirmedInt] = await Promise.all([
      this.prisma.reconciliationMatch.findFirst({
        where: {
          externalTransactionId: extTx.id,
          status: ReconciliationMatchStatus.CONFIRMED,
        },
      }),
      this.prisma.reconciliationMatch.findFirst({
        where: {
          internalTransactionId: intTx.id,
          status: ReconciliationMatchStatus.CONFIRMED,
        },
      }),
    ]);
    if (existingConfirmedExt || extTx.reconciliationStatus === ExternalTransactionReconStatus.MATCHED) {
      throw new ConflictException('External statement transaction is already matched.');
    }
    if (existingConfirmedInt) {
      throw new ConflictException('Internal ledger transaction is already matched to another statement entry.');
    }

    const extAmt = toDecimal(extTx.amount.toString());
    const matchedAmt = dto.matchedAmount ? toDecimal(dto.matchedAmount.trim()) : extAmt;
    if (matchedAmt.lessThanOrEqualTo(0) || matchedAmt.greaterThan(extAmt)) {
      throw new BadRequestException(
        `matchedAmount must be greater than zero and at most ${formatMoneyString(extAmt)}.`,
      );
    }

    const matchType = matchedAmt.lessThan(extAmt)
      ? ReconciliationMatchType.PARTIAL
      : ReconciliationMatchType.MANUAL;

    return this.prisma.$transaction(
      async (tx) => {
        const match = await tx.reconciliationMatch.create({
          data: {
            sessionId: session.id,
            externalTransactionId: extTx.id,
            internalTransactionId: intTx.id,
            matchType,
            status: ReconciliationMatchStatus.CONFIRMED,
            matchedAmount: new Prisma.Decimal(matchedAmt.toFixed(4)),
            confirmedById: actorUserId,
            confirmedAt: new Date(),
            rejectionReason: dto.notes?.trim() || null,
          },
        });

        await tx.externalStatementTransaction.update({
          where: { id: extTx.id },
          data: { reconciliationStatus: ExternalTransactionReconStatus.MATCHED },
        });

        if (matchType === ReconciliationMatchType.MANUAL && matchedAmt.equals(toDecimal(intTx.amount.toString()))) {
          await tx.financialTransaction.update({
            where: { id: intTx.id },
            data: { verificationStatus: VerificationStatus.VERIFIED },
          });
        }

        if (session.status === ReconciliationSessionStatus.NOT_RECONCILED) {
          await tx.reconciliationSession.update({
            where: { id: session.id },
            data: { status: ReconciliationSessionStatus.PARTIALLY_RECONCILED },
          });
        }

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'RECONCILIATION_MANUAL_MATCH',
            resourceType: 'ReconciliationMatch',
            resourceId: match.id,
            newValues: {
              externalTransactionId: extTx.id,
              internalTransactionId: intTx.id,
              matchedAmount: formatMoneyString(matchedAmt),
              matchType,
            },
          },
          tx,
        );

        return match;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async decideMatch(
    accountId: string,
    sessionId: string,
    matchId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: DecideMatchDto,
  ) {
    this.ensureAccountActive(context);
    const match = await this.prisma.reconciliationMatch.findFirst({
      where: {
        id: matchId,
        sessionId,
        session: { financialAccountId: accountId },
      },
      include: { externalTransaction: true, internalTransaction: true },
    });
    if (!match) {
      throw new NotFoundException('Reconciliation match not found.');
    }

    if (match.status === dto.decision) {
      return match;
    }

    if (dto.decision === ReconciliationMatchStatus.CONFIRMED) {
      const [extConflict, intConflict] = await Promise.all([
        this.prisma.reconciliationMatch.findFirst({
          where: {
            externalTransactionId: match.externalTransactionId,
            status: ReconciliationMatchStatus.CONFIRMED,
            id: { not: match.id },
          },
        }),
        this.prisma.reconciliationMatch.findFirst({
          where: {
            internalTransactionId: match.internalTransactionId,
            status: ReconciliationMatchStatus.CONFIRMED,
            id: { not: match.id },
          },
        }),
      ]);
      if (extConflict) {
        throw new ConflictException('External statement transaction already has a confirmed match.');
      }
      if (intConflict) {
        throw new ConflictException('Internal ledger transaction already has a confirmed match.');
      }
    }

    return this.prisma.$transaction(
      async (tx) => {
        const updatedMatch = await tx.reconciliationMatch.update({
          where: { id: match.id },
          data: {
            status: dto.decision,
            confirmedById:
              dto.decision === ReconciliationMatchStatus.CONFIRMED ? actorUserId : null,
            confirmedAt:
              dto.decision === ReconciliationMatchStatus.CONFIRMED ? new Date() : null,
            rejectionReason: dto.reason?.trim() || null,
          },
        });

        if (dto.decision === ReconciliationMatchStatus.CONFIRMED) {
          await tx.externalStatementTransaction.update({
            where: { id: match.externalTransactionId },
            data: { reconciliationStatus: ExternalTransactionReconStatus.MATCHED },
          });
          await tx.financialTransaction.update({
            where: { id: match.internalTransactionId },
            data: { verificationStatus: VerificationStatus.VERIFIED },
          });
        } else if (dto.decision === ReconciliationMatchStatus.DISPUTED) {
          await tx.externalStatementTransaction.update({
            where: { id: match.externalTransactionId },
            data: { reconciliationStatus: ExternalTransactionReconStatus.DISPUTED },
          });
          await tx.financialTransaction.update({
            where: { id: match.internalTransactionId },
            data: { verificationStatus: VerificationStatus.DISPUTED },
          });
        } else {
          await tx.externalStatementTransaction.update({
            where: { id: match.externalTransactionId },
            data: { reconciliationStatus: ExternalTransactionReconStatus.UNMATCHED },
          });
          if (match.status === ReconciliationMatchStatus.CONFIRMED) {
            const otherConfirmed = await tx.reconciliationMatch.findFirst({
              where: {
                internalTransactionId: match.internalTransactionId,
                status: ReconciliationMatchStatus.CONFIRMED,
                id: { not: match.id },
              },
            });
            if (!otherConfirmed) {
              await tx.financialTransaction.update({
                where: { id: match.internalTransactionId },
                data: { verificationStatus: VerificationStatus.RECORDED },
              });
            }
          }
        }

        await tx.reconciliationSession.update({
          where: { id: sessionId },
          data: {
            status:
              dto.decision === ReconciliationMatchStatus.DISPUTED
                ? ReconciliationSessionStatus.DISCREPANCY_DETECTED
                : ReconciliationSessionStatus.PARTIALLY_RECONCILED,
          },
        });

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'RECONCILIATION_MATCH_DECIDED',
            resourceType: 'ReconciliationMatch',
            resourceId: match.id,
            newValues: { decision: dto.decision, reason: dto.reason?.trim() || null },
          },
          tx,
        );

        return updatedMatch;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async flagExternalDiscrepancy(
    accountId: string,
    sessionId: string,
    externalTxId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: DisputeExternalDto,
  ) {
    this.ensureAccountActive(context);
    const [session, extTx] = await Promise.all([
      this.prisma.reconciliationSession.findFirst({
        where: { id: sessionId, financialAccountId: accountId },
      }),
      this.prisma.externalStatementTransaction.findFirst({
        where: { id: externalTxId, statement: { financialAccountId: accountId } },
      }),
    ]);
    if (!session) throw new NotFoundException('Reconciliation session not found.');
    if (!extTx) throw new NotFoundException('External transaction not found.');

    return this.prisma.$transaction(
      async (tx) => {
        const updated = await tx.externalStatementTransaction.update({
          where: { id: extTx.id },
          data: { reconciliationStatus: ExternalTransactionReconStatus.DISPUTED },
        });
        await tx.reconciliationSession.update({
          where: { id: session.id },
          data: { status: ReconciliationSessionStatus.DISCREPANCY_DETECTED },
        });
        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'RECONCILIATION_DISCREPANCY_FLAGGED',
            resourceType: 'ExternalStatementTransaction',
            resourceId: extTx.id,
            newValues: { sessionId: session.id, reason: dto.reason.trim() },
          },
          tx,
        );
        if (this.notificationsService) {
          await this.notificationsService.notifyAccountMembers(
            accountId,
            {
              groupId: context.groupId,
              excludeUserId: actorUserId,
              requiredPermission: 'RECONCILE_TRANSACTIONS',
              type: 'RECONCILIATION_DISCREPANCY',
              title: 'Reconciliation Discrepancy Flagged',
              message: `An external transaction (${extTx.reference ?? extTx.id}) was flagged as disputed: ${dto.reason.trim()}`,
              metadata: { sessionId: session.id, externalTransactionId: extTx.id },
            },
            tx,
          );
        }
        return updated;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async completeSession(
    accountId: string,
    sessionId: string,
    actorUserId: string,
    context: ActiveAccountContext,
    dto: CompleteReconciliationDto,
  ) {
    this.ensureAccountActive(context);
    const detail = await this.buildSessionDetail(this.prisma, accountId, sessionId);
    const hasUnresolved =
      detail.unmatchedExternal.length > 0 ||
      detail.unmatchedInternal.length > 0 ||
      detail.discrepancies.length > 0 ||
      detail.matches.some(
        (m) =>
          m.status === ReconciliationMatchStatus.SUGGESTED ||
          m.status === ReconciliationMatchStatus.DISPUTED,
      );

    const requestedStatus = dto.status;
    if (requestedStatus === ReconciliationSessionStatus.RECONCILED && hasUnresolved) {
      throw new BadRequestException(
        'Cannot mark session RECONCILED while unmatched transactions, pending suggestions, or discrepancies remain.',
      );
    }

    const nextStatus =
      requestedStatus ??
      (hasUnresolved
        ? ReconciliationSessionStatus.PARTIALLY_RECONCILED
        : ReconciliationSessionStatus.RECONCILED);

    return this.prisma.$transaction(
      async (tx) => {
        const updated = await tx.reconciliationSession.update({
          where: { id: sessionId },
          data: {
            status: nextStatus,
            completedById: actorUserId,
            completedAt: new Date(),
            ...(dto.notes !== undefined ? { notes: dto.notes.trim() || null } : {}),
          },
        });

        await this.auditService.log(
          {
            actorUserId,
            groupId: context.groupId,
            financialAccountId: accountId,
            action: 'RECONCILIATION_SESSION_COMPLETED',
            resourceType: 'ReconciliationSession',
            resourceId: sessionId,
            newValues: {
              status: nextStatus,
              matchedCount: detail.summary.matchedCount,
              unmatchedExternalCount: detail.summary.unmatchedExternalCount,
              unmatchedInternalCount: detail.summary.unmatchedInternalCount,
            },
          },
          tx,
        );

        if (
          this.notificationsService &&
          nextStatus === ReconciliationSessionStatus.DISCREPANCY_DETECTED
        ) {
          await this.notificationsService.notifyAccountMembers(
            accountId,
            {
              groupId: context.groupId,
              excludeUserId: actorUserId,
              requiredPermission: 'RECONCILE_TRANSACTIONS',
              type: 'RECONCILIATION_DISCREPANCY',
              title: 'Reconciliation Completed with Discrepancies',
              message: `A reconciliation session completed with status DISCREPANCY_DETECTED (${detail.summary.unmatchedExternalCount} unmatched external, ${detail.summary.unmatchedInternalCount} unmatched internal).`,
              metadata: { sessionId },
            },
            tx,
          );
        }

        return updated;
      },
      { maxWait: 10000, timeout: 20000 },
    );
  }

  async exportSessionReportCsv(accountId: string, sessionId: string): Promise<string> {
    const detail = await this.buildSessionDetail(this.prisma, accountId, sessionId);
    const lines: string[] = [];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;

    lines.push('SECTION,KEY_OR_DATE,REFERENCE,DESCRIPTION,DIRECTION,AMOUNT,STATUS');
    lines.push(['SUMMARY', 'Session ID', detail.session.id, '', '', '', detail.session.status].map(esc).join(','));
    lines.push(['SUMMARY', 'Period Start', detail.session.periodStart, '', '', '', ''].map(esc).join(','));
    lines.push(['SUMMARY', 'Period End', detail.session.periodEnd, '', '', '', ''].map(esc).join(','));
    lines.push(['SUMMARY', 'External Inflows', '', '', 'INFLOW', detail.summary.externalInflows, ''].map(esc).join(','));
    lines.push(['SUMMARY', 'External Outflows', '', '', 'OUTFLOW', detail.summary.externalOutflows, ''].map(esc).join(','));
    lines.push(['SUMMARY', 'Internal Inflows', '', '', 'INFLOW', detail.summary.internalInflows, ''].map(esc).join(','));
    lines.push(['SUMMARY', 'Internal Outflows', '', '', 'OUTFLOW', detail.summary.internalOutflows, ''].map(esc).join(','));

    for (const m of detail.matches) {
      lines.push(
        [
          'MATCH',
          m.externalTransaction.transactionDate,
          m.externalTransaction.reference ?? '',
          `${m.externalTransaction.description} <-> ${m.internalTransaction.transactionNumber}`,
          m.externalTransaction.direction,
          m.matchedAmount,
          `${m.matchType}:${m.status}`,
        ]
          .map(esc)
          .join(','),
      );
    }

    for (const ext of detail.unmatchedExternal) {
      lines.push(
        [
          'UNMATCHED_EXTERNAL',
          ext.transactionDate,
          ext.reference ?? '',
          ext.description,
          ext.direction,
          ext.amount,
          ext.reconciliationStatus,
        ]
          .map(esc)
          .join(','),
      );
    }

    for (const intl of detail.unmatchedInternal) {
      lines.push(
        [
          'UNMATCHED_INTERNAL',
          intl.transactionDate,
          intl.externalReference ?? intl.transactionNumber,
          intl.description,
          intl.direction,
          intl.amount,
          intl.verificationStatus,
        ]
          .map(esc)
          .join(','),
      );
    }

    return lines.join('\r\n');
  }

  // ==========================================================================
  // INTERNAL MATCHING & SESSION BUILDERS
  // ==========================================================================

  private async runAutoMatchingInTx(
    tx: Prisma.TransactionClient,
    accountId: string,
    sessionId: string,
    statementId: string | null,
    periodStart: Date,
    periodEnd: Date,
  ) {
    const extRows = await tx.externalStatementTransaction.findMany({
      where: {
        ...(statementId
          ? { statementId }
          : {
              statement: { financialAccountId: accountId, status: StatementImportStatus.IMPORTED },
              transactionDate: { gte: periodStart, lte: periodEnd },
            }),
        reconciliationStatus: ExternalTransactionReconStatus.UNMATCHED,
      },
      orderBy: { rowNumber: 'asc' },
    });

    if (extRows.length === 0) return;

    const internalTxs = await this.loadPostedInternalTransactions(
      tx,
      accountId,
      new Date(periodStart.getTime() - THREE_DAYS_MS),
      new Date(periodEnd.getTime() + THREE_DAYS_MS),
    );

    const usedInternalIds = new Set<string>();

    for (const ext of extRows) {
      const extRef = this.normalizeRef(ext.reference);
      const extAmt = toDecimal(ext.amount.toString());
      const extTime = ext.transactionDate.getTime();

      // 1. Exact reference + amount + direction
      let matchedInternal = internalTxs.find((it) => {
        if (usedInternalIds.has(it.id)) return false;
        const itRef = this.normalizeRef(it.externalReference);
        return (
          extRef !== '' &&
          itRef === extRef &&
          it.direction === ext.direction &&
          toDecimal(it.amount).equals(extAmt)
        );
      });
      let matchType: ReconciliationMatchType = ReconciliationMatchType.EXACT_REFERENCE;

      // 2. Potential match: same amount + direction + within 3 days
      if (!matchedInternal) {
        matchedInternal = internalTxs.find((it) => {
          if (usedInternalIds.has(it.id)) return false;
          const timeDiff = Math.abs(it.transactionDate.getTime() - extTime);
          return (
            it.direction === ext.direction &&
            toDecimal(it.amount).equals(extAmt) &&
            timeDiff <= THREE_DAYS_MS
          );
        });
        matchType = ReconciliationMatchType.AMOUNT_DATE;
      }

      if (matchedInternal) {
        usedInternalIds.add(matchedInternal.id);
        await tx.reconciliationMatch.create({
          data: {
            sessionId,
            externalTransactionId: ext.id,
            internalTransactionId: matchedInternal.id,
            matchType,
            status: ReconciliationMatchStatus.SUGGESTED,
            matchedAmount: new Prisma.Decimal(extAmt.toFixed(4)),
          },
        });
        await tx.externalStatementTransaction.update({
          where: { id: ext.id },
          data: { reconciliationStatus: ExternalTransactionReconStatus.SUGGESTED },
        });
      }
    }
  }

  private async buildSessionDetail(
    client: Prisma.TransactionClient | PrismaService,
    accountId: string,
    sessionId: string,
  ) {
    const session = await client.reconciliationSession.findFirst({
      where: { id: sessionId, financialAccountId: accountId },
      include: {
        statement: {
          include: {
            uploadedFile: { select: { id: true, originalName: true, sizeBytes: true } },
          },
        },
        createdBy: { select: { id: true, fullName: true, email: true } },
        completedBy: { select: { id: true, fullName: true, email: true } },
        matches: {
          include: {
            externalTransaction: true,
            internalTransaction: {
              select: {
                id: true,
                transactionNumber: true,
                category: true,
                amount: true,
                externalReference: true,
                description: true,
                transactionDate: true,
                verificationStatus: true,
              },
            },
            confirmedBy: { select: { id: true, fullName: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!session) {
      throw new NotFoundException('Reconciliation session not found.');
    }

    const extRows = await client.externalStatementTransaction.findMany({
      where: session.statementId
        ? { statementId: session.statementId }
        : {
            statement: { financialAccountId: accountId, status: StatementImportStatus.IMPORTED },
            transactionDate: { gte: session.periodStart, lte: session.periodEnd },
          },
      orderBy: { rowNumber: 'asc' },
    });

    const internalTxs = await this.loadPostedInternalTransactions(
      client,
      accountId,
      session.periodStart,
      session.periodEnd,
    );

    const matchedInternalIds = new Set(
      session.matches
        .filter((m) => m.status !== ReconciliationMatchStatus.REJECTED)
        .map((m) => m.internalTransactionId),
    );

    const unmatchedExternal = extRows.filter(
      (e) =>
        e.reconciliationStatus === ExternalTransactionReconStatus.UNMATCHED ||
        e.reconciliationStatus === ExternalTransactionReconStatus.DISPUTED,
    );
    const unmatchedInternal = internalTxs.filter((it) => !matchedInternalIds.has(it.id));

    // Identify amount, reference, and date discrepancies & duplicates
    const discrepancies: Array<{
      type:
        | 'AMOUNT_DISCREPANCY'
        | 'REFERENCE_DISCREPANCY'
        | 'DATE_DISCREPANCY'
        | 'DUPLICATE_ENTRY'
        | 'DISPUTED_ITEM';
      externalTransactionId: string;
      internalTransactionId?: string;
      message: string;
    }> = [];

    for (const m of session.matches) {
      if (m.status === ReconciliationMatchStatus.REJECTED) continue;
      const extRef = this.normalizeRef(m.externalTransaction.reference);
      const intRef = this.normalizeRef(m.internalTransaction.externalReference);
      if (extRef && intRef && extRef !== intRef) {
        discrepancies.push({
          type: 'REFERENCE_DISCREPANCY',
          externalTransactionId: m.externalTransactionId,
          internalTransactionId: m.internalTransactionId,
          message: `Reference mismatch on match: statement "${m.externalTransaction.reference}" vs ledger "${m.internalTransaction.externalReference}".`,
        });
      }
      const extDay = m.externalTransaction.transactionDate.toISOString().slice(0, 10);
      const intDay = m.internalTransaction.transactionDate.toISOString().slice(0, 10);
      if (extDay !== intDay) {
        discrepancies.push({
          type: 'DATE_DISCREPANCY',
          externalTransactionId: m.externalTransactionId,
          internalTransactionId: m.internalTransactionId,
          message: `Date mismatch on ${m.externalTransaction.reference ?? m.internalTransaction.transactionNumber}: statement ${extDay} vs ledger ${intDay}.`,
        });
      }
    }

    for (const ext of extRows) {
      if (ext.isDuplicateFlag) {
        discrepancies.push({
          type: 'DUPLICATE_ENTRY',
          externalTransactionId: ext.id,
          message: `Duplicate statement row #${ext.rowNumber} (${ext.reference ?? ext.description}, ${ext.amount.toString()}).`,
        });
      }
      if (ext.reconciliationStatus === ExternalTransactionReconStatus.DISPUTED) {
        discrepancies.push({
          type: 'DISPUTED_ITEM',
          externalTransactionId: ext.id,
          message: `Disputed statement entry #${ext.rowNumber}: ${ext.description}.`,
        });
      }
      const extRef = this.normalizeRef(ext.reference);
      if (extRef) {
        const refMatchDiffAmount = internalTxs.find(
          (it) =>
            this.normalizeRef(it.externalReference) === extRef &&
            !toDecimal(it.amount).equals(toDecimal(ext.amount.toString())),
        );
        if (refMatchDiffAmount) {
          discrepancies.push({
            type: 'AMOUNT_DISCREPANCY',
            externalTransactionId: ext.id,
            internalTransactionId: refMatchDiffAmount.id,
            message: `Reference ${ext.reference} amount mismatch: statement ${ext.amount.toString()} vs ledger ${refMatchDiffAmount.amount}.`,
          });
        }
      }
    }

    let externalInflows = new Decimal(0);
    let externalOutflows = new Decimal(0);
    for (const ext of extRows) {
      const amt = toDecimal(ext.amount.toString());
      if (ext.direction === TransactionDirection.INFLOW) externalInflows = externalInflows.plus(amt);
      else externalOutflows = externalOutflows.plus(amt);
    }

    let internalInflows = new Decimal(0);
    let internalOutflows = new Decimal(0);
    for (const it of internalTxs) {
      const amt = toDecimal(it.amount);
      if (it.direction === TransactionDirection.INFLOW) internalInflows = internalInflows.plus(amt);
      else internalOutflows = internalOutflows.plus(amt);
    }

    const confirmedCount = session.matches.filter(
      (m) => m.status === ReconciliationMatchStatus.CONFIRMED,
    ).length;

    return {
      session,
      matches: session.matches,
      unmatchedExternal,
      unmatchedInternal,
      discrepancies,
      summary: {
        totalExternalRows: extRows.length,
        totalInternalTransactions: internalTxs.length,
        matchedCount: confirmedCount,
        suggestedCount: session.matches.filter((m) => m.status === ReconciliationMatchStatus.SUGGESTED).length,
        unmatchedExternalCount: unmatchedExternal.length,
        unmatchedInternalCount: unmatchedInternal.length,
        discrepancyCount: discrepancies.length,
        externalInflows: formatMoneyString(externalInflows),
        externalOutflows: formatMoneyString(externalOutflows),
        internalInflows: formatMoneyString(internalInflows),
        internalOutflows: formatMoneyString(internalOutflows),
      },
    };
  }

  private async loadPostedInternalTransactions(
    client: Prisma.TransactionClient | PrismaService,
    accountId: string,
    start: Date,
    end: Date,
  ) {
    const txs = await client.financialTransaction.findMany({
      where: {
        financialAccountId: accountId,
        status: TransactionStatus.POSTED,
        transactionDate: { gte: start, lte: end },
      },
      include: {
        journalEntries: {
          include: {
            lines: {
              include: { ledgerAccount: { select: { code: true } } },
            },
          },
        },
      },
      orderBy: { transactionDate: 'desc' },
    });

    return txs.map((tx) => {
      let cashNet = new Decimal(0);
      for (const je of tx.journalEntries) {
        for (const line of je.lines) {
          if (CASH_ASSET_CODES.has(line.ledgerAccount.code)) {
            cashNet = cashNet
              .plus(toDecimal(line.debitAmount.toString()))
              .minus(toDecimal(line.creditAmount.toString()));
          }
        }
      }
      const direction = cashNet.greaterThanOrEqualTo(0)
        ? TransactionDirection.INFLOW
        : TransactionDirection.OUTFLOW;

      return {
        id: tx.id,
        transactionNumber: tx.transactionNumber,
        category: tx.category,
        amount: formatMoneyString(tx.amount.toString()),
        externalReference: tx.externalReference,
        description: tx.description,
        transactionDate: tx.transactionDate,
        verificationStatus: tx.verificationStatus,
        direction,
      };
    });
  }

  private async storePrivateFile(
    accountId: string,
    originalName: string,
    buffer: Buffer,
  ): Promise<string> {
    const baseDir = this.configService.get<string>('storage.localDir', './storage/private');
    const ext = path.extname(originalName).toLowerCase() || '.dat';
    const relativeKey = path.join('statements', accountId, `${randomUUID()}${ext}`);
    const fullPath = path.resolve(baseDir, relativeKey);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, buffer);
    return relativeKey;
  }

  private async readPrivateFile(storageKey: string): Promise<Buffer> {
    const baseDir = this.configService.get<string>('storage.localDir', './storage/private');
    const fullPath = path.resolve(baseDir, storageKey);
    try {
      return await fs.readFile(fullPath);
    } catch {
      throw new NotFoundException('Stored statement file could not be located.');
    }
  }

  private parseColumnMappingJson(raw?: string): ColumnMapping | undefined {
    if (!raw || !raw.trim()) return undefined;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') {
        throw new Error('Invalid object');
      }
      return parsed as ColumnMapping;
    } catch {
      throw new BadRequestException('columnMapping must be a valid JSON object.');
    }
  }

  private normalizeRef(ref?: string | null): string {
    return (ref ?? '').trim().toUpperCase().replace(/\s+/g, '');
  }

  private buildEntryFingerprint(
    date: Date,
    reference: string | null,
    amount: Decimal,
    direction: TransactionDirection,
  ): string {
    const day = date.toISOString().slice(0, 10);
    return `${day}|${this.normalizeRef(reference)}|${amount.toFixed(4)}|${direction}`;
  }
}
