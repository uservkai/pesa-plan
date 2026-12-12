import { PrismaClient } from '@prisma/client';
import Decimal from 'decimal.js';

async function main(): Promise<void> {
  const prisma = new PrismaClient();
  try {
    await prisma.$queryRaw`SELECT 1`;

    const migrations = await prisma.$queryRaw<Array<{ migration_name: string; finished_at: Date | null }>>`
      SELECT migration_name, finished_at FROM "_prisma_migrations" ORDER BY started_at ASC
    `;
    const unfinished = migrations.filter((m) => !m.finished_at);

    const [
      users,
      groups,
      groupMemberships,
      accounts,
      accountMemberships,
      transactions,
      journalEntries,
      journalLines,
      auditLogs,
      externalStatements,
      uploadedFiles,
      reconciliationSessions,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.group.count(),
      prisma.groupMembership.count(),
      prisma.financialAccount.count(),
      prisma.accountMembership.count(),
      prisma.financialTransaction.count(),
      prisma.journalEntry.count(),
      prisma.journalLine.count(),
      prisma.auditLog.count(),
      prisma.externalStatement.count(),
      prisma.uploadedFile.count(),
      prisma.reconciliationSession.count(),
    ]);

    const lineAggregates = await prisma.journalLine.groupBy({
      by: ['journalEntryId'],
      _sum: { debitAmount: true, creditAmount: true },
    });

    const unbalancedEntries = lineAggregates.filter((row) => {
      const debit = new Decimal(row._sum.debitAmount?.toString() ?? '0');
      const credit = new Decimal(row._sum.creditAmount?.toString() ?? '0');
      return !debit.equals(credit);
    });

    console.log(
      JSON.stringify(
        {
          status: unfinished.length === 0 && unbalancedEntries.length === 0 ? 'VERIFIED' : 'ISSUES_FOUND',
          migrationsApplied: migrations.length,
          unfinishedMigrations: unfinished.map((m) => m.migration_name),
          counts: {
            users,
            groups,
            groupMemberships,
            accounts,
            accountMemberships,
            transactions,
            journalEntries,
            journalLines,
            auditLogs,
            externalStatements,
            uploadedFiles,
            reconciliationSessions,
          },
          unbalancedJournalEntries: unbalancedEntries.length,
        },
        null,
        2,
      ),
    );

    if (unfinished.length > 0 || unbalancedEntries.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    await prisma.$disconnect();
  }
}

void main();
