-- CreateEnum
CREATE TYPE "ReconciliationPolicy" AS ENUM ('INTERNAL_ONLY', 'EXTERNAL_RECONCILIATION_OPTIONAL', 'EXTERNAL_RECONCILIATION_REQUIRED');

-- AlterTable
ALTER TABLE "AccountConfiguration" ADD COLUMN     "reconciliationPolicy" "ReconciliationPolicy" NOT NULL DEFAULT 'EXTERNAL_RECONCILIATION_OPTIONAL';

-- AlterTable
ALTER TABLE "Contribution" ADD COLUMN     "allocatedToPledgeAmount" DECIMAL(19,4) NOT NULL DEFAULT 0,
ADD COLUMN     "unallocatedAmount" DECIMAL(19,4) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "FinancialAccount" ADD COLUMN     "lastReopenReason" TEXT,
ADD COLUMN     "reopenCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "reopenedAt" TIMESTAMPTZ(3),
ADD COLUMN     "reopenedById" UUID;

-- CreateTable
CREATE TABLE "IdempotencyRecord" (
    "id" UUID NOT NULL,
    "financialAccountId" UUID NOT NULL,
    "scope" VARCHAR(80) NOT NULL,
    "idempotencyKey" VARCHAR(128) NOT NULL,
    "requestHash" VARCHAR(64) NOT NULL,
    "statusCode" INTEGER NOT NULL DEFAULT 200,
    "responseBody" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IdempotencyRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "IdempotencyRecord_createdAt_idx" ON "IdempotencyRecord"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "IdempotencyRecord_financialAccountId_scope_idempotencyKey_key" ON "IdempotencyRecord"("financialAccountId", "scope", "idempotencyKey");

-- CreateIndex
CREATE INDEX "FinancialTransaction_financialAccountId_transactionDate_cre_idx" ON "FinancialTransaction"("financialAccountId", "transactionDate", "createdAt");

-- AddForeignKey
ALTER TABLE "FinancialAccount" ADD CONSTRAINT "FinancialAccount_reopenedById_fkey" FOREIGN KEY ("reopenedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IdempotencyRecord" ADD CONSTRAINT "IdempotencyRecord_financialAccountId_fkey" FOREIGN KEY ("financialAccountId") REFERENCES "FinancialAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
