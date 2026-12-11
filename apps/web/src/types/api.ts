export interface UserProfile {
  id: string;
  email: string;
  phone: string | null;
  fullName: string;
  status: string;
  timezone: string;
  lastLoginAt: string | null;
  createdAt: string;
  deletionRequestedAt?: string | null;
  deletionScheduledFor?: string | null;
  deletionCancelledAt?: string | null;
}

export interface AccountDeletionRequestResult {
  status: string;
  deletionRequestedAt: string;
  deletionScheduledFor: string;
  cancellationDeadline: string;
  gracePeriodDays: number;
  message: string;
}

export interface AccountDeletionCancelResult {
  cancelled: boolean;
  status: string;
  deletionCancelledAt: string;
  message: string;
}

export interface RoleSummary {
  id: string;
  code: string;
  name: string;
  scope?: string;
  description?: string | null;
  permissions?: string[];
}

export type OfficialPosition = 'CHAIRPERSON' | 'TREASURER' | 'SECRETARY' | 'AUDITOR';

export interface GroupSummary {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  category: string | null;
  country: string;
  currency: string;
  contactEmail: string | null;
  contactPhone: string | null;
  registrationNumber: string | null;
  status: string;
  createdAt: string;
  memberCount: number;
  currentUserRole: RoleSummary;
  officialPosition?: OfficialPosition | null;
  isOwner?: boolean;
  permissions: string[];
}

export interface GroupMember {
  id: string;
  groupId: string;
  userId: string;
  status: string;
  joinedAt: string | null;
  officialPosition?: OfficialPosition | null;
  isOwner?: boolean;
  user: {
    id: string;
    fullName: string;
    email: string;
    phone: string | null;
    status: string;
  };
  role: RoleSummary;
}

export interface GroupInvitation {
  id: string;
  groupId: string;
  email: string | null;
  phone: string | null;
  inviteCode: string;
  status: string;
  expiresAt: string;
  respondedAt?: string | null;
  createdAt: string;
  role: RoleSummary;
  group?: {
    id: string;
    name: string;
    slug?: string;
    category?: string | null;
    currency?: string;
  };
  invitedBy?: {
    id: string;
    fullName: string;
    email: string;
  };
}

export interface MembershipRequestItem {
  id: string;
  groupId: string;
  userId: string;
  inviteCodeUsed: string | null;
  message: string | null;
  status: string;
  createdAt: string;
  user: {
    id: string;
    fullName: string;
    email: string;
    phone: string | null;
  };
}

export interface UserSessionInfo {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  expiresAt: string;
  createdAt: string;
  isCurrent: boolean;
}

export interface AuthResponse {
  user: UserProfile;
  accessToken: string;
  sessionId: string;
}

export type AccountType =
  | 'FUNDRAISING'
  | 'SHARE_SAVINGS'
  | 'SAVINGS_LENDING'
  | 'WELFARE_EMERGENCY'
  | 'CUSTOM';

export type AccountStatus = 'DRAFT' | 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
export type ContributionVisibility = 'TRANSPARENT' | 'PRIVATE';
export type ReconciliationPolicy =
  | 'INTERNAL_ONLY'
  | 'EXTERNAL_RECONCILIATION_OPTIONAL'
  | 'EXTERNAL_RECONCILIATION_REQUIRED';

export interface FinancialAccountSummary {
  id: string;
  groupId: string;
  name: string;
  accountType: AccountType;
  description: string | null;
  purpose: string | null;
  currency: string;
  status: AccountStatus;
  contributionVisibility: ContributionVisibility;
  reconciliationPolicy?: ReconciliationPolicy;
  createdAt: string;
  recordedBalance: string;
  postedTransactionCount: number;
  memberCount: number;
  currentUserRole: RoleSummary;
  permissions: string[];
}

export interface FinancialAccountDetail extends FinancialAccountSummary {
  totalDebits: string;
  totalCredits: string;
  isLedgerBalanced: boolean;
  closedAt?: string | null;
  closedBy?: { id: string; fullName: string; email: string } | null;
  reopenedAt?: string | null;
  reopenedBy?: { id: string; fullName: string; email: string } | null;
  lastReopenReason?: string | null;
  reopenCount?: number;
  configuration?: {
    reconciliationPolicy: ReconciliationPolicy;
  } | null;
}

export interface LedgerAccountItem {
  id: string;
  code: string;
  name: string;
  category: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
  normalBalance: 'DEBIT' | 'CREDIT';
  isSystem: boolean;
  totalDebits: string;
  totalCredits: string;
  balance: string;
}

export interface AccountLedgerSummary {
  financialAccountId: string;
  recordedBalance: string;
  totalDebits: string;
  totalCredits: string;
  isBalanced: boolean;
  accounts: LedgerAccountItem[];
}

export interface FinancialIntegrityIssue {
  severity: 'ERROR' | 'WARNING' | 'INFO';
  code: string;
  message: string;
  resourceType?: string;
  resourceId?: string;
}

export interface FinancialIntegrityReport {
  isHealthy: boolean;
  reconciliationPolicy?: ReconciliationPolicy;
  recordedBalance: string;
  isLedgerBalanced: boolean;
  summary: {
    unpostedCount: number;
    unreconciledCount: number;
    openReconDiscrepancies: number;
    paidExpensesMissingTx: number;
    paidWelfareMissingTx: number;
    reversedContributionsNotSynced: number;
    overAllocatedPledgeCount?: number;
  };
  issues: FinancialIntegrityIssue[];
}

export interface JournalLineItem {
  id: string;
  ledgerAccountId: string;
  debitAmount: string;
  creditAmount: string;
  currency: string;
  memo: string | null;
  ledgerAccount: {
    id: string;
    code: string;
    name: string;
    category: string;
  };
}

export interface JournalEntryItem {
  id: string;
  entryNumber: string;
  description: string;
  postedAt: string;
  isReversal: boolean;
  reversedEntryId: string | null;
  lines: JournalLineItem[];
}

export interface FinancialTransactionItem {
  id: string;
  financialAccountId: string;
  transactionNumber: string;
  category: string;
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'POSTED' | 'REVERSED';
  amount: string;
  currency: string;
  paymentMethod: string | null;
  externalReference: string | null;
  description: string;
  transactionDate: string;
  postedAt: string | null;
  reversedAt: string | null;
  reversalReason: string | null;
  reversalOf?: { id: string; transactionNumber: string } | null;
  reversedByTransactions?: Array<{ id: string; transactionNumber: string; createdAt: string }>;
  recordedBy: { id: string; fullName: string; email: string };
  approvedBy?: { id: string; fullName: string; email: string } | null;
  journalEntries: JournalEntryItem[];
  references?: Array<{ id: string; provider: string; referenceCode: string; rawPayload: unknown }>;
}

export interface AuditLogItem {
  id: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  previousValues: unknown;
  newValues: unknown;
  createdAt: string;
  actor: { id: string; fullName: string; email: string } | null;
}

export interface FundraisingSummary {
  financialAccountId: string;
  name: string;
  description: string | null;
  currency: string;
  contributionVisibility: ContributionVisibility;
  campaign: {
    id: string;
    targetAmount: string;
    startDate: string;
    endDate: string | null;
  } | null;
  targetAmount: string;
  totalPledged: string;
  totalReceived: string;
  outstandingPledges: string;
  totalApprovedExpenses: string;
  totalPaidExpenses: string;
  remainingRecordedBalance: string;
  completionPercentage: string | null;
  myTotalPledged: string;
  myTotalContributed: string;
  canViewIndividualContributions: boolean;
}

export interface PledgeItem {
  id: string;
  memberUserId: string | null;
  pledgerName: string;
  pledgerContact: string | null;
  amount: string;
  fulfilledAmount: string;
  currency: string;
  description: string | null;
  pledgeDate: string;
  expectedDate: string | null;
  status: 'PENDING' | 'PARTIALLY_FULFILLED' | 'FULFILLED' | 'CANCELLED';
}

export interface ContributionItem {
  id: string;
  pledgeId: string | null;
  contributorUserId: string | null;
  contributorType: string;
  contributorName: string | null;
  amount: string;
  allocatedToPledgeAmount?: string;
  unallocatedAmount?: string;
  currency: string;
  paymentMethod: string;
  paymentReference: string | null;
  transactionDate: string;
  verificationStatus: string;
  notes: string | null;
  transaction: { id: string; transactionNumber: string; status: string } | null;
}

export interface ExpenseApprovalRule {
  requiredApprovals: number;
  allowSelfApproval: boolean;
}

export interface ExpenseItem {
  id: string;
  title: string;
  description: string;
  category: string;
  payee: string;
  amount: string;
  currency: string;
  paymentMethod: string | null;
  paymentReference: string | null;
  paidAt: string | null;
  status: string;
  submittedBy: { id: string; fullName: string; email: string };
  paidBy: { id: string; fullName: string; email: string } | null;
  paymentTransaction: { id: string; transactionNumber: string; status: string } | null;
  approvalRequest: {
    id: string;
    requiredApprovals: number;
    status: string;
    decisions: Array<{
      id: string;
      decision: 'APPROVED' | 'REJECTED';
      comment: string | null;
      decidedAt: string;
      decidedBy: { id: string; fullName: string };
    }>;
  } | null;
}

export interface ShareConfigurationItem {
  id: string;
  shareValue: string;
  minShares: number;
  maxShares: number | null;
  allowMemberSelfPurchase?: boolean;
  requirePurchaseApproval?: boolean;
  investmentPeriodDuration?: string;
  contributionAmount?: string | null;
  contributionFrequency: string;
  contributionDueDay?: number | null;
  contributionCustomIntervalDays?: number | null;
  contributionGraceDays?: number;
  allowMemberPaymentSubmission?: boolean;
  requirePaymentVerification?: boolean;
  penaltiesEnabled?: boolean;
  penaltyType?: 'FIXED' | 'PERCENTAGE';
  penaltyAmount?: string;
  penaltyRecurring?: boolean;
  penaltyMaxCap?: string | null;
  penaltyOnPartialPayment?: boolean;
  penaltyCompounding?: boolean;
  allowTransfer: boolean;
  allowRedemption: boolean;
  minHoldingPeriodDays?: number;
  redemptionNoticeDays?: number;
  allowPartialRedemption?: boolean;
  distributionMethod: string;
  liquidityReservePercent?: string;
  minLiquidityReserve?: string;
  maxLendingPercent?: string;
  maxIndividualLoan?: string | null;
  totalLendingExposureLimit?: string | null;
  offsetPrincipal?: boolean;
  offsetInterest?: boolean;
  offsetPenalties?: boolean;
  requireOffsetApproval?: boolean;
}

export interface InvestmentPeriodItem {
  id: string;
  name: string;
  durationType: string;
  startDate: string;
  endDate: string;
  status: 'UPCOMING' | 'ACTIVE' | 'CLOSED' | 'SETTLED';
  distributionMethod: string;
}

export interface SharePoolPosition {
  totalPoolPosition: string;
  cashAvailable: string;
  outstandingLoanPrincipal: string;
  outstandingLoanInterest: string;
  outstandingLoanPenalties: string;
  pendingDisbursements: string;
  requiredReserves: string;
  availableForNewLoans: string;
  maxIndividualLoan: string | null;
}

export interface ShareSummary {
  financialAccountId: string;
  currency: string;
  configuration: ShareConfigurationItem | null;
  activePeriod?: InvestmentPeriodItem | null;
  periods?: InvestmentPeriodItem[];
  totalShares: string;
  totalShareValue: string;
  totalCapitalContributed?: string;
  recordedBalance: string;
  poolPosition?: SharePoolPosition;
  myShares: string;
  myShareValue: string;
  shareholdings: Array<{
    id: string;
    userId: string;
    totalShares: string;
    totalValue: string;
    capitalContributed?: string;
    unappliedCredit?: string;
    membershipDate?: string | null;
    initialPurchaseDate?: string | null;
    commitmentStartDate?: string | null;
    lastPaymentDate?: string | null;
    membershipStatus?: string;
    user: { id: string; fullName: string; email: string };
    obligationsSummary?: {
      totalObligations: string;
      amountPaid: string;
      outstandingObligations: string;
      arrears: string;
      penaltiesAssessed: string;
      penaltiesCollected: string;
      amountPaidInAdvance: string;
      linkedLoanBalance: string;
    };
  }>;
}

export interface ShareTransactionItem {
  id: string;
  type: string;
  status?: string;
  shares: string;
  sharePrice: string;
  totalAmount: string;
  paymentMethod?: string | null;
  paymentReference?: string | null;
  transactionDate?: string | null;
  reason: string | null;
  notes?: string | null;
  createdAt: string;
  user: { id: string; fullName: string; email: string };
  targetUser?: { id: string; fullName: string; email: string } | null;
  recordedBy?: { id: string; fullName: string } | null;
  approvedBy?: { id: string; fullName: string } | null;
  transaction: { id: string; transactionNumber: string; status: string } | null;
}

export interface ContributionArrangementItem {
  id: string;
  userId: string;
  expectedAmount: string;
  frequency: string;
  dueDay: number;
  graceDays: number;
  effectiveStartDate: string;
  endDate: string | null;
  isPaused: boolean;
  isBackdated: boolean;
  backdateReason: string | null;
  changeReason: string | null;
  status: string;
  user?: { id: string; fullName: string; email: string };
  investmentPeriod?: { id: string; name: string } | null;
}

export interface ContributionObligationItem {
  id: string;
  userId: string;
  periodIndex: number;
  periodLabel: string;
  dueDate: string;
  effectiveDueDate: string;
  graceEndDate: string;
  expectedAmount: string;
  paidAmount: string;
  penaltyAssessed: string;
  penaltyPaid: string;
  penaltyWaived: string;
  status: string;
  isPrepaid: boolean;
  user?: { id: string; fullName: string; email: string };
}

export interface ContributionPaymentItem {
  id: string;
  userId: string;
  amount: string;
  unallocatedCredit: string;
  paymentMethod: string;
  paymentReference: string | null;
  actualPaymentDate: string;
  verificationStatus: string;
  isPrepayment: boolean;
  notes: string | null;
  user?: { id: string; fullName: string; email: string };
  allocations?: Array<{
    id: string;
    allocatedAmount: string;
    allocatedToPenalty: string;
    obligation: { id: string; periodLabel: string; dueDate: string; status: string };
  }>;
}

export interface ObligationPenaltyItem {
  id: string;
  userId: string;
  obligationId: string;
  amount: string;
  collectedAmount: string;
  waivedAmount: string;
  status: string;
  assessedAt: string;
  disputeReason: string | null;
  waiveReason: string | null;
  user?: { id: string; fullName: string; email: string };
  obligation?: { id: string; periodLabel: string; dueDate: string };
}

export interface DistributionItem {
  id: string;
  totalIncome: string;
  totalExpenses: string;
  interestIncomeReceived?: string;
  penaltiesCollected?: string;
  otherIncome?: string;
  outstandingLoanPrincipal?: string;
  requiredReserves?: string;
  otherLiabilities?: string;
  distributableSurplus: string;
  distributedAmount: string;
  totalLoanOffsets?: string;
  netPayableAmount?: string;
  allocationMethod: string;
  status: string;
  createdAt: string;
  investmentPeriod?: { id: string; name: string } | null;
  allocations: Array<{
    id: string;
    userId: string;
    eligibleShares: string;
    shareMonths?: string;
    grossEntitlement?: string;
    amount: string;
    loanId?: string | null;
    loanOffsetPrincipal?: string;
    loanOffsetInterest?: string;
    loanOffsetPenalties?: string;
    totalLoanOffset?: string;
    netPayable?: string;
    paidAmount?: string;
    paymentStatus?: string;
    user: { id: string; fullName: string; email: string };
  }>;
}

export interface SavingsSummary {
  financialAccountId: string;
  currency: string;
  withdrawalRules?: {
    allowWithdrawals: boolean;
    minRemainingBalance: string;
  };
  totalSavingsBalance: string;
  mySavingsBalance: string;
  memberBalances: Array<{
    userId: string;
    fullName: string;
    email: string;
    balance: string;
  }>;
  records: Array<{
    id: string;
    type: 'DEPOSIT' | 'WITHDRAWAL';
    amount: string;
    createdAt: string;
    user: { id: string; fullName: string; email: string };
    transaction: { id: string; transactionNumber: string; status: string; transactionDate: string };
  }>;
}

export interface LoanConfigurationItem {
  id: string;
  fundingAccountId?: string | null;
  fundingAccount?: {
    id: string;
    name: string;
    accountType: string;
    status: string;
    currency: string;
  } | null;
  monthlyInterestRate: string;
  interestMethod: 'DECLINING_PRINCIPAL_SIMPLE' | 'FLAT_RATE';
  repaymentAllocation: 'INTEREST_FIRST' | 'PRINCIPAL_FIRST';
  allowPartialRepayment: boolean;
  roundingDecimals: number;
  minMembershipDays?: number;
  minSharesRequired?: number;
  minContributionAmount?: string;
  maxLoanAmount?: string | null;
  maxLoanToShareRatio?: string | null;
  maxRepaymentMonths?: number;
  requireGuarantors?: boolean;
  minGuarantors?: number;
  blockIfArrears?: boolean;
  blockIfExistingLoan?: boolean;
}

export interface LoanConfigResponse {
  configuration: LoanConfigurationItem | null;
  eligibleFundingAccounts: Array<{ id: string; name: string; currency: string; status: string }>;
  poolPosition: SharePoolPosition | null;
}

export interface LoanApplicationItem {
  id: string;
  applicantUserId: string;
  requestedAmount: string;
  purpose: string;
  repaymentMonths: number;
  supportingInfo?: string | null;
  status: 'PENDING' | 'MORE_INFO_REQUIRED' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN' | 'CANCELLED';
  reviewNotes: string | null;
  appliedAt: string;
  applicant: { id: string; fullName: string; email: string };
  loan: { id: string; status: string; disbursedAt: string | null } | null;
}

export interface LoanItem {
  id: string;
  fundingAccountId?: string | null;
  borrowerUserId: string;
  principalAmount: string;
  interestRate: string;
  interestMethod: string;
  repaymentAllocation: string;
  outstandingPrincipal: string;
  outstandingInterest: string;
  outstandingPenalties?: string;
  status: string;
  disbursedAt: string | null;
  dueDate: string | null;
  borrower: { id: string; fullName: string; email: string };
  application: { id: string; purpose: string; repaymentMonths: number };
  schedules: Array<{
    id: string;
    installmentNumber: number;
    dueDate: string;
    expectedPrincipal: string;
    expectedInterest: string;
    paidPrincipal: string;
    paidInterest: string;
    status: string;
  }>;
  repayments: Array<{
    id: string;
    totalAmount: string;
    allocatedToInterest: string;
    allocatedToPrincipal: string;
    allocatedToPenalties?: string;
    repaidAt: string;
  }>;
}

export interface WelfareSummary {
  financialAccountId: string;
  currency: string;
  rules: {
    minContributionTotal: string;
    maxAssistanceAmount: string | null;
    waitingPeriodDays: number;
    allowSelfApproval: boolean;
  };
  totalContributed: string;
  myContributed: string;
  totalApproved: string;
  totalDisbursed: string;
  recordedBalance: string;
  requests: Array<{
    id: string;
    beneficiaryUserId: string;
    title: string;
    description: string;
    requestedAmount: string;
    approvedAmount: string | null;
    status: string;
    createdAt: string;
    beneficiary: { id: string; fullName: string; email: string };
    expense: { id: string; status: string; paymentReference: string | null } | null;
  }>;
}

export interface ExternalStatementItem {
  id: string;
  financialAccountId: string;
  sourceType: 'MPESA' | 'BANK' | 'CASH' | 'OTHER';
  fileFormat: 'CSV' | 'XLSX';
  openingBalance: string | null;
  closingBalance: string | null;
  status: 'UPLOADED' | 'PREVIEWED' | 'IMPORTED' | 'FAILED';
  importedAt: string | null;
  createdAt: string;
  uploadedFile: { id: string; originalName: string; sizeBytes: number; mimeType?: string };
  importedBy: { id: string; fullName: string; email: string };
  _count?: { transactions: number; sessions: number };
}

export interface StatementUploadPreview {
  statement: ExternalStatementItem;
  detectedHeaders: string[];
  validRowCount: number;
  errorCount: number;
  duplicateCount: number;
  validationErrors: Array<{ rowNumber: number; message: string }>;
  previewRows: Array<{
    rowNumber: number;
    transactionDate: string;
    reference: string | null;
    description: string;
    amount: string;
    direction: 'INFLOW' | 'OUTFLOW';
    isDuplicateFlag: boolean;
  }>;
}

export interface ReconciliationSessionItem {
  id: string;
  financialAccountId: string;
  statementId: string | null;
  periodStart: string;
  periodEnd: string;
  openingExternalBalance: string | null;
  closingExternalBalance: string | null;
  status:
    | 'NOT_RECONCILED'
    | 'PARTIALLY_RECONCILED'
    | 'RECONCILED'
    | 'DISCREPANCY_DETECTED'
    | 'UNDER_REVIEW';
  completedAt: string | null;
  notes: string | null;
  createdAt: string;
  statement: {
    id: string;
    sourceType: string;
    fileFormat: string;
    uploadedFile: { originalName: string };
  } | null;
  createdBy: { id: string; fullName: string };
  completedBy: { id: string; fullName: string } | null;
  _count?: { matches: number };
}

export interface ReconciliationSessionDetail {
  session: ReconciliationSessionItem;
  matches: Array<{
    id: string;
    externalTransactionId: string;
    internalTransactionId: string;
    matchType: 'EXACT_REFERENCE' | 'AMOUNT_DATE' | 'MANUAL' | 'PARTIAL';
    status: 'SUGGESTED' | 'CONFIRMED' | 'REJECTED' | 'DISPUTED';
    matchedAmount: string;
    rejectionReason: string | null;
    externalTransaction: {
      id: string;
      rowNumber: number;
      transactionDate: string;
      reference: string | null;
      description: string;
      amount: string;
      direction: 'INFLOW' | 'OUTFLOW';
      isDuplicateFlag: boolean;
      reconciliationStatus: string;
    };
    internalTransaction: {
      id: string;
      transactionNumber: string;
      category: string;
      amount: string;
      externalReference: string | null;
      description: string;
      transactionDate: string;
      verificationStatus: string;
    };
    confirmedBy: { id: string; fullName: string } | null;
  }>;
  unmatchedExternal: Array<{
    id: string;
    rowNumber: number;
    transactionDate: string;
    reference: string | null;
    description: string;
    amount: string;
    direction: 'INFLOW' | 'OUTFLOW';
    isDuplicateFlag: boolean;
    reconciliationStatus: string;
  }>;
  unmatchedInternal: Array<{
    id: string;
    transactionNumber: string;
    category: string;
    amount: string;
    externalReference: string | null;
    description: string;
    transactionDate: string;
    verificationStatus: string;
    direction: 'INFLOW' | 'OUTFLOW';
  }>;
  discrepancies: Array<{
    type:
      | 'AMOUNT_DISCREPANCY'
      | 'REFERENCE_DISCREPANCY'
      | 'DATE_DISCREPANCY'
      | 'DUPLICATE_ENTRY'
      | 'DISPUTED_ITEM';
    externalTransactionId: string;
    internalTransactionId?: string;
    message: string;
  }>;
  summary: {
    totalExternalRows: number;
    totalInternalTransactions: number;
    matchedCount: number;
    suggestedCount: number;
    unmatchedExternalCount: number;
    unmatchedInternalCount: number;
    discrepancyCount: number;
    externalInflows: string;
    externalOutflows: string;
    internalInflows: string;
    internalOutflows: string;
  };
}

export interface AccountMemberItem {
  id: string;
  financialAccountId: string;
  userId: string;
  status: string;
  user: { id: string; fullName: string; email: string; phone: string | null };
  role: RoleSummary;
  permissionOverrides: Array<{ permissionCode: string; granted: boolean }>;
}

export interface NotificationItem {
  id: string;
  userId: string;
  groupId: string | null;
  financialAccountId: string | null;
  type: string;
  title: string;
  message: string;
  metadata?: Record<string, unknown> | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
  group?: { id: string; name: string } | null;
  financialAccount?: { id: string; name: string; accountType: AccountType } | null;
  canNavigateToGroup?: boolean;
  canNavigateToAccount?: boolean;
}

export interface NotificationListResponse {
  items: NotificationItem[];
  total: number;
  unreadCount: number;
  limit: number;
  offset: number;
}
