-- CreateEnum
CREATE TYPE "InvestmentPeriodDuration" AS ENUM ('WEEKLY', 'MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'ANNUALLY', 'CUSTOM');

-- CreateEnum
CREATE TYPE "InvestmentPeriodStatus" AS ENUM ('UPCOMING', 'ACTIVE', 'CLOSED', 'SETTLED');

-- CreateEnum
CREATE TYPE "ShareTransactionStatus" AS ENUM ('PENDING_VERIFICATION', 'APPROVED', 'REJECTED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "ShareMembershipStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'EXITED', 'DECEASED');

-- CreateEnum
CREATE TYPE "ArrangementStatus" AS ENUM ('UPCOMING', 'ACTIVE', 'PAUSED', 'SUPERSEDED', 'ENDED');

-- CreateEnum
CREATE TYPE "ObligationStatus" AS ENUM ('UPCOMING', 'DUE', 'PARTIAL', 'PAID', 'PAID_IN_ADVANCE', 'OVERDUE', 'WAIVED');

-- CreateEnum
CREATE TYPE "PenaltyType" AS ENUM ('FIXED', 'PERCENTAGE');

-- CreateEnum
CREATE TYPE "PenaltyStatus" AS ENUM ('ASSESSED', 'PARTIAL', 'COLLECTED', 'WAIVED', 'DISPUTED');

-- CreateEnum
CREATE TYPE "SettlementPaymentStatus" AS ENUM ('PENDING', 'OFFSET_FULL', 'PAID');

-- AlterTable
ALTER TABLE "ShareConfiguration" ADD COLUMN     "allowMemberPaymentSubmission" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "allowMemberSelfPurchase" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "allowPartialRedemption" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "contributionAmount" DECIMAL(19,4),
ADD COLUMN     "contributionCustomIntervalDays" INTEGER,
ADD COLUMN     "contributionDueDay" INTEGER DEFAULT 1,
ADD COLUMN     "contributionGraceDays" INTEGER NOT NULL DEFAULT 5,
ADD COLUMN     "investmentPeriodDuration" "InvestmentPeriodDuration" NOT NULL DEFAULT 'ANNUALLY',
ADD COLUMN     "liquidityReservePercent" DECIMAL(5,2) NOT NULL DEFAULT 10,
ADD COLUMN     "maxIndividualLoan" DECIMAL(19,4),
ADD COLUMN     "maxLendingPercent" DECIMAL(5,2) NOT NULL DEFAULT 80,
ADD COLUMN     "minHoldingPeriodDays" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "minLiquidityReserve" DECIMAL(19,4) NOT NULL DEFAULT 0,
ADD COLUMN     "offsetInterest" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "offsetPenalties" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "offsetPrincipal" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "penaltiesEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "penaltyAmount" DECIMAL(19,4) NOT NULL DEFAULT 0,
ADD COLUMN     "penaltyCompounding" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "penaltyMaxCap" DECIMAL(19,4),
ADD COLUMN     "penaltyOnPartialPayment" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "penaltyRecurring" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "penaltyType" "PenaltyType" NOT NULL DEFAULT 'FIXED',
ADD COLUMN     "redemptionNoticeDays" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "requireOffsetApproval" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "requirePaymentVerification" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "requirePurchaseApproval" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "totalLendingExposureLimit" DECIMAL(19,4),
ALTER COLUMN "distributionMethod" SET DEFAULT 'TIME_WEIGHTED_SHARES';

-- AlterTable
ALTER TABLE "MemberShareholding" ADD COLUMN     "capitalContributed" DECIMAL(19,4) NOT NULL DEFAULT 0,
ADD COLUMN     "commitmentStartDate" TIMESTAMPTZ(3),
ADD COLUMN     "initialPurchaseDate" TIMESTAMPTZ(3),
ADD COLUMN     "lastPaymentDate" TIMESTAMPTZ(3),
ADD COLUMN     "membershipDate" TIMESTAMPTZ(3),
ADD COLUMN     "membershipStatus" "ShareMembershipStatus" NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN     "statusNotes" TEXT,
ADD COLUMN     "unappliedCredit" DECIMAL(19,4) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "ShareTransaction" ADD COLUMN     "approvedAt" TIMESTAMPTZ(3),
ADD COLUMN     "approvedById" UUID,
ADD COLUMN     "backdateAuthorizedById" UUID,
ADD COLUMN     "backdateReason" TEXT,
ADD COLUMN     "completedAt" TIMESTAMPTZ(3),
ADD COLUMN     "isBackdated" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "paymentMethod" "PaymentMethod",
ADD COLUMN     "paymentReference" VARCHAR(160),
ADD COLUMN     "rejectionReason" TEXT,
ADD COLUMN     "status" "ShareTransactionStatus" NOT NULL DEFAULT 'COMPLETED',
ADD COLUMN     "transactionDate" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "Distribution" ADD COLUMN     "interestIncomeReceived" DECIMAL(19,4) NOT NULL DEFAULT 0,
ADD COLUMN     "investmentPeriodId" UUID,
ADD COLUMN     "netPayableAmount" DECIMAL(19,4) NOT NULL DEFAULT 0,
ADD COLUMN     "otherIncome" DECIMAL(19,4) NOT NULL DEFAULT 0,
ADD COLUMN     "otherLiabilities" DECIMAL(19,4) NOT NULL DEFAULT 0,
ADD COLUMN     "outstandingLoanPrincipal" DECIMAL(19,4) NOT NULL DEFAULT 0,
ADD COLUMN     "outstandingReceivables" DECIMAL(19,4) NOT NULL DEFAULT 0,
ADD COLUMN     "penaltiesCollected" DECIMAL(19,4) NOT NULL DEFAULT 0,
ADD COLUMN     "requiredReserves" DECIMAL(19,4) NOT NULL DEFAULT 0,
ADD COLUMN     "settledAt" TIMESTAMPTZ(3),
ADD COLUMN     "totalLoanOffsets" DECIMAL(19,4) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "DistributionAllocation" ADD COLUMN     "grossEntitlement" DECIMAL(19,4) NOT NULL DEFAULT 0,
ADD COLUMN     "loanId" UUID,
ADD COLUMN     "loanOffsetInterest" DECIMAL(19,4) NOT NULL DEFAULT 0,
ADD COLUMN     "loanOffsetPenalties" DECIMAL(19,4) NOT NULL DEFAULT 0,
ADD COLUMN     "loanOffsetPrincipal" DECIMAL(19,4) NOT NULL DEFAULT 0,
ADD COLUMN     "netPayable" DECIMAL(19,4) NOT NULL DEFAULT 0,
ADD COLUMN     "paidAmount" DECIMAL(19,4) NOT NULL DEFAULT 0,
ADD COLUMN     "paidAt" TIMESTAMPTZ(3),
ADD COLUMN     "paymentStatus" "SettlementPaymentStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "shareMonths" DECIMAL(19,4) NOT NULL DEFAULT 0,
ADD COLUMN     "totalLoanOffset" DECIMAL(19,4) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "LoanConfiguration" ADD COLUMN     "blockIfArrears" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "blockIfExistingLoan" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "fundingAccountId" UUID,
ADD COLUMN     "maxLoanAmount" DECIMAL(19,4),
ADD COLUMN     "maxLoanToShareRatio" DECIMAL(8,2),
ADD COLUMN     "maxRepaymentMonths" INTEGER NOT NULL DEFAULT 24,
ADD COLUMN     "minContributionAmount" DECIMAL(19,4) NOT NULL DEFAULT 0,
ADD COLUMN     "minGuarantors" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "minMembershipDays" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "minSharesRequired" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "requireGuarantors" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "LoanApplication" ADD COLUMN     "eligibilitySnapshot" JSONB,
ADD COLUMN     "guarantorUserIds" JSONB,
ADD COLUMN     "supportingInfo" TEXT;

-- AlterTable
ALTER TABLE "Loan" ADD COLUMN     "fundingAccountId" UUID,
ADD COLUMN     "outstandingPenalties" DECIMAL(19,4) NOT NULL DEFAULT 0,
ADD COLUMN     "poolDisbursementTxId" UUID;

-- AlterTable
ALTER TABLE "LoanRepayment" ADD COLUMN     "allocatedToPenalties" DECIMAL(19,4) NOT NULL DEFAULT 0,
ADD COLUMN     "poolRepaymentTxId" UUID;

-- CreateTable
CREATE TABLE "InvestmentPeriod" (
    "id" UUID NOT NULL,
    "financialAccountId" UUID NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "durationType" "InvestmentPeriodDuration" NOT NULL DEFAULT 'ANNUALLY',
    "startDate" TIMESTAMPTZ(3) NOT NULL,
    "endDate" TIMESTAMPTZ(3) NOT NULL,
    "status" "InvestmentPeriodStatus" NOT NULL DEFAULT 'ACTIVE',
    "distributionMethod" "DistributionMethod" NOT NULL DEFAULT 'TIME_WEIGHTED_SHARES',
    "settlementRules" JSONB,
    "closedAt" TIMESTAMPTZ(3),
    "settledAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "InvestmentPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContributionArrangement" (
    "id" UUID NOT NULL,
    "financialAccountId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "investmentPeriodId" UUID,
    "expectedAmount" DECIMAL(19,4) NOT NULL,
    "frequency" "ContributionFrequency" NOT NULL DEFAULT 'MONTHLY',
    "dueDay" INTEGER NOT NULL DEFAULT 1,
    "customIntervalDays" INTEGER,
    "graceDays" INTEGER NOT NULL DEFAULT 5,
    "effectiveStartDate" TIMESTAMPTZ(3) NOT NULL,
    "endDate" TIMESTAMPTZ(3),
    "isPaused" BOOLEAN NOT NULL DEFAULT false,
    "isBackdated" BOOLEAN NOT NULL DEFAULT false,
    "backdateReason" TEXT,
    "authorizedById" UUID,
    "previousArrangementId" UUID,
    "changeReason" TEXT,
    "changedById" UUID NOT NULL,
    "status" "ArrangementStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ContributionArrangement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContributionObligation" (
    "id" UUID NOT NULL,
    "financialAccountId" UUID NOT NULL,
    "arrangementId" UUID NOT NULL,
    "investmentPeriodId" UUID,
    "userId" UUID NOT NULL,
    "periodIndex" INTEGER NOT NULL,
    "periodLabel" VARCHAR(80) NOT NULL,
    "dueDate" TIMESTAMPTZ(3) NOT NULL,
    "effectiveDueDate" TIMESTAMPTZ(3) NOT NULL,
    "graceEndDate" TIMESTAMPTZ(3) NOT NULL,
    "expectedAmount" DECIMAL(19,4) NOT NULL,
    "paidAmount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "penaltyAssessed" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "penaltyPaid" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "penaltyWaived" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "status" "ObligationStatus" NOT NULL DEFAULT 'DUE',
    "isPrepaid" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ContributionObligation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContributionPayment" (
    "id" UUID NOT NULL,
    "financialAccountId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "transactionId" UUID,
    "amount" DECIMAL(19,4) NOT NULL,
    "unallocatedCredit" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "paymentMethod" "PaymentMethod" NOT NULL,
    "paymentReference" VARCHAR(160),
    "actualPaymentDate" TIMESTAMPTZ(3) NOT NULL,
    "recordedById" UUID NOT NULL,
    "verificationStatus" "VerificationStatus" NOT NULL DEFAULT 'RECORDED',
    "verifiedById" UUID,
    "verifiedAt" TIMESTAMPTZ(3),
    "isPrepayment" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ContributionPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContributionAllocation" (
    "id" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "obligationId" UUID NOT NULL,
    "allocatedAmount" DECIMAL(19,4) NOT NULL,
    "allocatedToPenalty" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContributionAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ObligationPenalty" (
    "id" UUID NOT NULL,
    "financialAccountId" UUID NOT NULL,
    "obligationId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "collectedAmount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "waivedAmount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "status" "PenaltyStatus" NOT NULL DEFAULT 'ASSESSED',
    "assessedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disputeReason" TEXT,
    "waivedById" UUID,
    "waivedAt" TIMESTAMPTZ(3),
    "waiveReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ObligationPenalty_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InvestmentPeriod_financialAccountId_status_idx" ON "InvestmentPeriod"("financialAccountId", "status");

-- CreateIndex
CREATE INDEX "ContributionArrangement_financialAccountId_userId_status_idx" ON "ContributionArrangement"("financialAccountId", "userId", "status");

-- CreateIndex
CREATE INDEX "ContributionObligation_financialAccountId_userId_status_idx" ON "ContributionObligation"("financialAccountId", "userId", "status");

-- CreateIndex
CREATE INDEX "ContributionObligation_financialAccountId_dueDate_idx" ON "ContributionObligation"("financialAccountId", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "ContributionObligation_arrangementId_periodIndex_key" ON "ContributionObligation"("arrangementId", "periodIndex");

-- CreateIndex
CREATE UNIQUE INDEX "ContributionPayment_transactionId_key" ON "ContributionPayment"("transactionId");

-- CreateIndex
CREATE INDEX "ContributionPayment_financialAccountId_userId_idx" ON "ContributionPayment"("financialAccountId", "userId");

-- CreateIndex
CREATE INDEX "ContributionPayment_financialAccountId_verificationStatus_idx" ON "ContributionPayment"("financialAccountId", "verificationStatus");

-- CreateIndex
CREATE INDEX "ContributionAllocation_obligationId_idx" ON "ContributionAllocation"("obligationId");

-- CreateIndex
CREATE UNIQUE INDEX "ContributionAllocation_paymentId_obligationId_key" ON "ContributionAllocation"("paymentId", "obligationId");

-- CreateIndex
CREATE INDEX "ObligationPenalty_financialAccountId_userId_status_idx" ON "ObligationPenalty"("financialAccountId", "userId", "status");

-- CreateIndex
CREATE INDEX "ObligationPenalty_obligationId_idx" ON "ObligationPenalty"("obligationId");

-- CreateIndex
CREATE INDEX "ShareTransaction_financialAccountId_status_idx" ON "ShareTransaction"("financialAccountId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Loan_poolDisbursementTxId_key" ON "Loan"("poolDisbursementTxId");

-- CreateIndex
CREATE INDEX "Loan_fundingAccountId_status_idx" ON "Loan"("fundingAccountId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "LoanRepayment_poolRepaymentTxId_key" ON "LoanRepayment"("poolRepaymentTxId");

-- AddForeignKey
ALTER TABLE "InvestmentPeriod" ADD CONSTRAINT "InvestmentPeriod_financialAccountId_fkey" FOREIGN KEY ("financialAccountId") REFERENCES "FinancialAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShareTransaction" ADD CONSTRAINT "ShareTransaction_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShareTransaction" ADD CONSTRAINT "ShareTransaction_backdateAuthorizedById_fkey" FOREIGN KEY ("backdateAuthorizedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContributionArrangement" ADD CONSTRAINT "ContributionArrangement_financialAccountId_fkey" FOREIGN KEY ("financialAccountId") REFERENCES "FinancialAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContributionArrangement" ADD CONSTRAINT "ContributionArrangement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContributionArrangement" ADD CONSTRAINT "ContributionArrangement_investmentPeriodId_fkey" FOREIGN KEY ("investmentPeriodId") REFERENCES "InvestmentPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContributionArrangement" ADD CONSTRAINT "ContributionArrangement_authorizedById_fkey" FOREIGN KEY ("authorizedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContributionArrangement" ADD CONSTRAINT "ContributionArrangement_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContributionArrangement" ADD CONSTRAINT "ContributionArrangement_previousArrangementId_fkey" FOREIGN KEY ("previousArrangementId") REFERENCES "ContributionArrangement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContributionObligation" ADD CONSTRAINT "ContributionObligation_financialAccountId_fkey" FOREIGN KEY ("financialAccountId") REFERENCES "FinancialAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContributionObligation" ADD CONSTRAINT "ContributionObligation_arrangementId_fkey" FOREIGN KEY ("arrangementId") REFERENCES "ContributionArrangement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContributionObligation" ADD CONSTRAINT "ContributionObligation_investmentPeriodId_fkey" FOREIGN KEY ("investmentPeriodId") REFERENCES "InvestmentPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContributionObligation" ADD CONSTRAINT "ContributionObligation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContributionPayment" ADD CONSTRAINT "ContributionPayment_financialAccountId_fkey" FOREIGN KEY ("financialAccountId") REFERENCES "FinancialAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContributionPayment" ADD CONSTRAINT "ContributionPayment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContributionPayment" ADD CONSTRAINT "ContributionPayment_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "FinancialTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContributionPayment" ADD CONSTRAINT "ContributionPayment_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContributionPayment" ADD CONSTRAINT "ContributionPayment_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContributionAllocation" ADD CONSTRAINT "ContributionAllocation_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "ContributionPayment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContributionAllocation" ADD CONSTRAINT "ContributionAllocation_obligationId_fkey" FOREIGN KEY ("obligationId") REFERENCES "ContributionObligation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ObligationPenalty" ADD CONSTRAINT "ObligationPenalty_financialAccountId_fkey" FOREIGN KEY ("financialAccountId") REFERENCES "FinancialAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ObligationPenalty" ADD CONSTRAINT "ObligationPenalty_obligationId_fkey" FOREIGN KEY ("obligationId") REFERENCES "ContributionObligation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ObligationPenalty" ADD CONSTRAINT "ObligationPenalty_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ObligationPenalty" ADD CONSTRAINT "ObligationPenalty_waivedById_fkey" FOREIGN KEY ("waivedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Distribution" ADD CONSTRAINT "Distribution_investmentPeriodId_fkey" FOREIGN KEY ("investmentPeriodId") REFERENCES "InvestmentPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DistributionAllocation" ADD CONSTRAINT "DistributionAllocation_loanId_fkey" FOREIGN KEY ("loanId") REFERENCES "Loan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoanConfiguration" ADD CONSTRAINT "LoanConfiguration_fundingAccountId_fkey" FOREIGN KEY ("fundingAccountId") REFERENCES "FinancialAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Loan" ADD CONSTRAINT "Loan_fundingAccountId_fkey" FOREIGN KEY ("fundingAccountId") REFERENCES "FinancialAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Loan" ADD CONSTRAINT "Loan_poolDisbursementTxId_fkey" FOREIGN KEY ("poolDisbursementTxId") REFERENCES "FinancialTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoanRepayment" ADD CONSTRAINT "LoanRepayment_poolRepaymentTxId_fkey" FOREIGN KEY ("poolRepaymentTxId") REFERENCES "FinancialTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

