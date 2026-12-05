export interface UserProfile {
  id: string;
  email: string;
  phone: string | null;
  fullName: string;
  status: string;
  timezone: string;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface RoleSummary {
  id: string;
  code: string;
  name: string;
  scope?: string;
  description?: string | null;
  permissions?: string[];
}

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
  permissions: string[];
}

export interface GroupMember {
  id: string;
  groupId: string;
  userId: string;
  status: string;
  joinedAt: string | null;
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

export interface AccountMemberItem {
  id: string;
  financialAccountId: string;
  userId: string;
  status: string;
  user: { id: string; fullName: string; email: string; phone: string | null };
  role: RoleSummary;
  permissionOverrides: Array<{ permissionCode: string; granted: boolean }>;
}
