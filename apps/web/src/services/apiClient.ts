import { getApiBaseUrl } from '../config/env';
import type {
  AccountLedgerSummary,
  AccountMemberItem,
  AccountType,
  AuditLogItem,
  AuthResponse,
  ContributionArrangementItem,
  ContributionItem,
  ContributionObligationItem,
  ContributionPaymentItem,
  ContributionVisibility,
  DistributionItem,
  ExpenseApprovalRule,
  ExpenseItem,
  ExternalStatementItem,
  FinancialAccountDetail,
  FinancialAccountSummary,
  FinancialIntegrityReport,
  FinancialTransactionItem,
  FundraisingSummary,
  GroupInvitation,
  GroupMember,
  GroupSummary,
  InvestmentPeriodItem,
  LedgerAccountItem,
  LoanApplicationItem,
  LoanConfigResponse,
  LoanConfigurationItem,
  LoanItem,
  MembershipRequestItem,
  NotificationItem,
  NotificationListResponse,
  ObligationPenaltyItem,
  OfficialPosition,
  PledgeItem,
  ReconciliationPolicy,
  ReconciliationSessionDetail,
  ReconciliationSessionItem,
  RegisterResponse,
  RoleSummary,
  SavingsSummary,
  ShareSummary,
  ShareTransactionItem,
  StatementUploadPreview,
  UserProfile,
  UserSessionInfo,
  WelfareSummary,
} from '../types/api';

export interface HealthResponse {
  status: 'ok' | 'degraded';
  service: string;
  version: string;
  database: 'connected' | 'disconnected';
  defaultCurrency: string;
  timezone: string;
  timestamp: string;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
    public readonly requiresEmailVerification?: boolean,
    public readonly email?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

// Access token stored strictly in memory — never in localStorage or sessionStorage.
let inMemoryAccessToken: string | null = null;

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

function getBaseUrl(): string {
  return getApiBaseUrl().replace(/\/+$/, '');
}

async function parseErrorPayload(response: Response): Promise<{
  message: string;
  code?: string;
  requiresEmailVerification?: boolean;
  email?: string;
}> {
  try {
    const body = (await response.json()) as {
      error?: unknown;
      message?: unknown;
      code?: unknown;
      requiresEmailVerification?: unknown;
      email?: unknown;
    };
    const raw = body.error ?? body.message;
    let message = `Request failed with HTTP ${response.status}`;
    if (Array.isArray(raw)) {
      message = raw.join(', ');
    } else if (typeof raw === 'string' && raw.trim()) {
      message = raw;
    }
    return {
      message,
      code: typeof body.code === 'string' ? body.code : undefined,
      requiresEmailVerification:
        typeof body.requiresEmailVerification === 'boolean'
          ? body.requiresEmailVerification
          : undefined,
      email: typeof body.email === 'string' ? body.email : undefined,
    };
  } catch {
    // ignore JSON parse errors
  }
  return { message: `Request failed with HTTP ${response.status}` };
}

async function parseErrorMessage(response: Response): Promise<string> {
  const payload = await parseErrorPayload(response);
  return payload.message;
}

async function tryRefreshAccessToken(): Promise<string | null> {
  try {
    const response = await fetch(`${getBaseUrl()}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      credentials: 'include',
      body: JSON.stringify({}),
    });
    if (!response.ok) {
      inMemoryAccessToken = null;
      return null;
    }
    const data = (await response.json()) as AuthResponse;
    inMemoryAccessToken = data.accessToken;
    return data.accessToken;
  } catch {
    inMemoryAccessToken = null;
    return null;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { skipAuthRefresh?: boolean } = {},
): Promise<T> {
  const { skipAuthRefresh, headers, ...rest } = options;
  const requestHeaders = new Headers(headers);
  requestHeaders.set('Accept', 'application/json');
  if (rest.body && !requestHeaders.has('Content-Type')) {
    requestHeaders.set('Content-Type', 'application/json');
  }
  if (inMemoryAccessToken) {
    requestHeaders.set('Authorization', `Bearer ${inMemoryAccessToken}`);
  }

  let response = await fetch(`${getBaseUrl()}${path}`, {
    ...rest,
    headers: requestHeaders,
    credentials: 'include',
  });

  if (response.status === 401 && !skipAuthRefresh && !path.startsWith('/auth/')) {
    const refreshed = await tryRefreshAccessToken();
    if (refreshed) {
      requestHeaders.set('Authorization', `Bearer ${refreshed}`);
      response = await fetch(`${getBaseUrl()}${path}`, {
        ...rest,
        headers: requestHeaders,
        credentials: 'include',
      });
    }
  }

  if (!response.ok) {
    const err = await parseErrorPayload(response);
    throw new ApiError(
      response.status,
      err.message,
      err.code,
      err.requiresEmailVerification,
      err.email,
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export async function fetchApiHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return apiRequest<HealthResponse>('/health', { method: 'GET', signal, skipAuthRefresh: true });
}

export const authApi = {
  register(payload: {
    fullName: string;
    email: string;
    phone?: string;
    password: string;
    timezone?: string;
  }): Promise<RegisterResponse> {
    return apiRequest<RegisterResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
      skipAuthRefresh: true,
    });
  },
  verifyEmail(payload: {
    email: string;
    code: string;
  }): Promise<{ verified: boolean; message: string }> {
    return apiRequest<{ verified: boolean; message: string }>('/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify(payload),
      skipAuthRefresh: true,
    });
  },
  resendVerification(payload: { email: string }): Promise<{ message: string }> {
    return apiRequest<{ message: string }>('/auth/resend-verification', {
      method: 'POST',
      body: JSON.stringify(payload),
      skipAuthRefresh: true,
    });
  },
  requestEmailChange(payload: {
    currentPassword: string;
    newEmail: string;
  }): Promise<{ pendingEmail: string; message: string }> {
    return apiRequest<{ pendingEmail: string; message: string }>('/auth/email-change/request', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  confirmEmailChange(payload: {
    newEmail: string;
    code: string;
  }): Promise<{ user: UserProfile; message: string }> {
    return apiRequest<{ user: UserProfile; message: string }>('/auth/email-change/confirm', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  login(payload: { email: string; password: string }): Promise<AuthResponse> {
    return apiRequest<AuthResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
      skipAuthRefresh: true,
    });
  },
  refresh(): Promise<AuthResponse> {
    return apiRequest<AuthResponse>('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({}),
      skipAuthRefresh: true,
    });
  },
  logout(): Promise<{ success: boolean }> {
    return apiRequest<{ success: boolean }>('/auth/logout', { method: 'POST' });
  },
  logoutAll(): Promise<{ success: boolean }> {
    return apiRequest<{ success: boolean }>('/auth/logout-all', { method: 'POST' });
  },
  listSessions(): Promise<UserSessionInfo[]> {
    return apiRequest<UserSessionInfo[]>('/auth/sessions', { method: 'GET' });
  },
  revokeSession(sessionId: string): Promise<{ success: boolean }> {
    return apiRequest<{ success: boolean }>(`/auth/sessions/${sessionId}`, { method: 'DELETE' });
  },
  changePassword(payload: {
    currentPassword: string;
    newPassword: string;
  }): Promise<{ success: boolean; message: string }> {
    return apiRequest('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  forgotPassword(payload: { email: string }): Promise<{ message: string }> {
    return apiRequest<{ message: string }>('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify(payload),
      skipAuthRefresh: true,
    });
  },
  resetPassword(payload: {
    email: string;
    code: string;
    newPassword: string;
  }): Promise<{ message: string }> {
    return apiRequest<{ message: string }>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
      skipAuthRefresh: true,
    });
  },
};

export const usersApi = {
  getMe(): Promise<UserProfile> {
    return apiRequest<UserProfile>('/users/me', { method: 'GET' });
  },
  updateMe(payload: {
    fullName?: string;
    phone?: string | null;
    timezone?: string;
  }): Promise<UserProfile> {
    return apiRequest<UserProfile>('/users/me', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  getMyInvitations(): Promise<GroupInvitation[]> {
    return apiRequest<GroupInvitation[]>('/users/me/invitations', { method: 'GET' });
  },
};

export const groupsApi = {
  listMyGroups(): Promise<GroupSummary[]> {
    return apiRequest<GroupSummary[]>('/groups', { method: 'GET' });
  },
  createGroup(payload: {
    name: string;
    description?: string;
    category?: string;
    country?: string;
    currency?: string;
    contactEmail?: string;
    contactPhone?: string;
    registrationNumber?: string;
  }): Promise<GroupSummary> {
    return apiRequest<GroupSummary>('/groups', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  getGroup(groupId: string): Promise<GroupSummary> {
    return apiRequest<GroupSummary>(`/groups/${groupId}`, { method: 'GET' });
  },
  updateGroup(
    groupId: string,
    payload: {
      name?: string;
      description?: string | null;
      category?: string | null;
      country?: string;
      currency?: string;
      contactEmail?: string | null;
      contactPhone?: string | null;
      registrationNumber?: string | null;
    },
  ): Promise<GroupSummary> {
    return apiRequest<GroupSummary>(`/groups/${groupId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  archiveGroup(groupId: string): Promise<GroupSummary> {
    return apiRequest<GroupSummary>(`/groups/${groupId}/archive`, { method: 'POST' });
  },
  switchGroup(groupId: string): Promise<GroupSummary> {
    return apiRequest<GroupSummary>(`/groups/${groupId}/switch`, { method: 'POST' });
  },
  listRoles(groupId: string): Promise<RoleSummary[]> {
    return apiRequest<RoleSummary[]>(`/groups/${groupId}/roles`, { method: 'GET' });
  },
  listMembers(groupId: string): Promise<GroupMember[]> {
    return apiRequest<GroupMember[]>(`/groups/${groupId}/members`, { method: 'GET' });
  },
  changeMemberRole(groupId: string, memberId: string, roleCode: string): Promise<GroupMember> {
    return apiRequest<GroupMember>(`/groups/${groupId}/members/${memberId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ roleCode }),
    });
  },
  updateMemberPosition(
    groupId: string,
    memberId: string,
    officialPosition: OfficialPosition | null,
  ): Promise<GroupMember> {
    return apiRequest<GroupMember>(`/groups/${groupId}/members/${memberId}/position`, {
      method: 'PATCH',
      body: JSON.stringify({ officialPosition }),
    });
  },
  transferOwnership(
    groupId: string,
    targetUserId: string,
    newRoleForPreviousOwner?: string,
  ): Promise<{ success: boolean }> {
    return apiRequest(`/groups/${groupId}/transfer-ownership`, {
      method: 'POST',
      body: JSON.stringify({ targetUserId, newRoleForPreviousOwner }),
    });
  },
  removeMember(groupId: string, memberId: string): Promise<{ id: string; status: string }> {
    return apiRequest(`/groups/${groupId}/members/${memberId}`, { method: 'DELETE' });
  },
  leaveGroup(groupId: string): Promise<{ id: string; status: string }> {
    return apiRequest(`/groups/${groupId}/leave`, { method: 'POST' });
  },
  createInvitation(
    groupId: string,
    payload: { email?: string; phone?: string; roleCode: string },
  ): Promise<GroupInvitation> {
    return apiRequest<GroupInvitation>(`/groups/${groupId}/invitations`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  listInvitations(groupId: string): Promise<GroupInvitation[]> {
    return apiRequest<GroupInvitation[]>(`/groups/${groupId}/invitations`, { method: 'GET' });
  },
  revokeInvitation(groupId: string, invitationId: string): Promise<{ id: string; status: string }> {
    return apiRequest(`/groups/${groupId}/invitations/${invitationId}`, { method: 'DELETE' });
  },
  requestJoinByCode(inviteCode: string, message?: string): Promise<unknown> {
    return apiRequest('/groups/join-requests', {
      method: 'POST',
      body: JSON.stringify({ inviteCode, message }),
    });
  },
  listRequests(groupId: string): Promise<MembershipRequestItem[]> {
    return apiRequest<MembershipRequestItem[]>(`/groups/${groupId}/requests`, { method: 'GET' });
  },
  approveRequest(groupId: string, requestId: string, roleCode = 'MEMBER'): Promise<unknown> {
    return apiRequest(`/groups/${groupId}/requests/${requestId}/approve`, {
      method: 'POST',
      body: JSON.stringify({ roleCode }),
    });
  },
  rejectRequest(groupId: string, requestId: string): Promise<unknown> {
    return apiRequest(`/groups/${groupId}/requests/${requestId}/reject`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
};

export const invitationsApi = {
  accept(invitationId: string): Promise<{ membershipId: string; groupId: string }> {
    return apiRequest(`/invitations/${invitationId}/accept`, { method: 'POST' });
  },
  reject(invitationId: string): Promise<{ id: string; status: string }> {
    return apiRequest(`/invitations/${invitationId}/reject`, { method: 'POST' });
  },
};

export const accountsApi = {
  listByGroup(groupId: string): Promise<FinancialAccountSummary[]> {
    return apiRequest<FinancialAccountSummary[]>(`/groups/${groupId}/accounts`, { method: 'GET' });
  },
  create(
    groupId: string,
    payload: {
      name: string;
      accountType: AccountType;
      description?: string;
      purpose?: string;
      currency?: string;
      contributionVisibility?: ContributionVisibility;
      reconciliationPolicy?: ReconciliationPolicy;
    },
  ): Promise<FinancialAccountSummary> {
    return apiRequest<FinancialAccountSummary>(`/groups/${groupId}/accounts`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  getDetails(accountId: string): Promise<FinancialAccountDetail> {
    return apiRequest<FinancialAccountDetail>(`/accounts/${accountId}`, { method: 'GET' });
  },
  update(
    accountId: string,
    payload: {
      name?: string;
      description?: string | null;
      purpose?: string | null;
      contributionVisibility?: ContributionVisibility;
      status?: 'DRAFT' | 'ACTIVE' | 'SUSPENDED';
      reconciliationPolicy?: ReconciliationPolicy;
    },
  ): Promise<FinancialAccountDetail> {
    return apiRequest<FinancialAccountDetail>(`/accounts/${accountId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  deactivate(accountId: string, status: 'SUSPENDED' | 'CLOSED' = 'CLOSED'): Promise<unknown> {
    return apiRequest(`/accounts/${accountId}/deactivate`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
  },
  reopen(accountId: string, reason: string): Promise<FinancialAccountDetail> {
    return apiRequest<FinancialAccountDetail>(`/accounts/${accountId}/reopen`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },
  delete(accountId: string): Promise<{ deleted: boolean; id: string }> {
    return apiRequest<{ deleted: boolean; id: string }>(`/accounts/${accountId}`, {
      method: 'DELETE',
    });
  },
  listAuditLogs(accountId: string): Promise<AuditLogItem[]> {
    return apiRequest<AuditLogItem[]>(`/accounts/${accountId}/audit-logs`, { method: 'GET' });
  },
  listMembers(accountId: string): Promise<AccountMemberItem[]> {
    return apiRequest<AccountMemberItem[]>(`/accounts/${accountId}/members`, { method: 'GET' });
  },
  listRoles(accountId: string): Promise<RoleSummary[]> {
    return apiRequest<RoleSummary[]>(`/accounts/${accountId}/roles`, { method: 'GET' });
  },
  addMember(
    accountId: string,
    payload: { userId: string; roleCode: string },
  ): Promise<AccountMemberItem> {
    return apiRequest<AccountMemberItem>(`/accounts/${accountId}/members`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  removeMember(accountId: string, memberId: string): Promise<{ id: string; status: string }> {
    return apiRequest(`/accounts/${accountId}/members/${memberId}`, { method: 'DELETE' });
  },
};

export const ledgerApi = {
  getLedgerSummary(accountId: string): Promise<AccountLedgerSummary> {
    return apiRequest<AccountLedgerSummary>(`/accounts/${accountId}/ledger`, { method: 'GET' });
  },
  getIntegrityReport(accountId: string): Promise<FinancialIntegrityReport> {
    return apiRequest<FinancialIntegrityReport>(`/accounts/${accountId}/ledger/integrity`, {
      method: 'GET',
    });
  },
  listLedgerAccounts(accountId: string): Promise<LedgerAccountItem[]> {
    return apiRequest<LedgerAccountItem[]>(`/accounts/${accountId}/ledger-accounts`, {
      method: 'GET',
    });
  },
  createLedgerAccount(
    accountId: string,
    payload: {
      code: string;
      name: string;
      category: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
      normalBalance: 'DEBIT' | 'CREDIT';
    },
  ): Promise<LedgerAccountItem> {
    return apiRequest<LedgerAccountItem>(`/accounts/${accountId}/ledger-accounts`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  listTransactions(accountId: string): Promise<FinancialTransactionItem[]> {
    return apiRequest<FinancialTransactionItem[]>(`/accounts/${accountId}/transactions`, {
      method: 'GET',
    });
  },
  getTransaction(transactionId: string): Promise<FinancialTransactionItem> {
    return apiRequest<FinancialTransactionItem>(`/transactions/${transactionId}`, {
      method: 'GET',
    });
  },
  createTransaction(
    accountId: string,
    payload: {
      category: string;
      amount: string;
      paymentMethod?: string;
      externalReference?: string;
      description: string;
      transactionDate: string;
      idempotencyKey?: string;
      postImmediately?: boolean;
      referenceTransactionId?: string;
      lines: Array<{
        ledgerAccountId: string;
        debitAmount: string;
        creditAmount: string;
        memo?: string;
      }>;
    },
  ): Promise<FinancialTransactionItem> {
    return apiRequest<FinancialTransactionItem>(`/accounts/${accountId}/transactions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  submitTransaction(transactionId: string): Promise<FinancialTransactionItem> {
    return apiRequest<FinancialTransactionItem>(`/transactions/${transactionId}/submit`, {
      method: 'POST',
    });
  },
  postTransaction(transactionId: string): Promise<FinancialTransactionItem> {
    return apiRequest<FinancialTransactionItem>(`/transactions/${transactionId}/post`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
  reverseTransaction(transactionId: string, reason: string): Promise<FinancialTransactionItem> {
    return apiRequest<FinancialTransactionItem>(`/transactions/${transactionId}/reverse`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },
};

export const fundraisingApi = {
  getSummary(accountId: string): Promise<FundraisingSummary> {
    return apiRequest<FundraisingSummary>(`/accounts/${accountId}/fundraising`, { method: 'GET' });
  },
  upsertCampaign(
    accountId: string,
    payload: {
      name?: string;
      description?: string;
      targetAmount: string;
      startDate: string;
      endDate?: string | null;
    },
  ): Promise<unknown> {
    return apiRequest(`/accounts/${accountId}/fundraising/campaign`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  listPledges(accountId: string): Promise<PledgeItem[]> {
    return apiRequest<PledgeItem[]>(`/accounts/${accountId}/pledges`, { method: 'GET' });
  },
  createPledge(
    accountId: string,
    payload: {
      pledgerName?: string;
      pledgerContact?: string;
      amount: string;
      description?: string;
      expectedDate?: string;
    },
  ): Promise<PledgeItem> {
    return apiRequest<PledgeItem>(`/accounts/${accountId}/pledges`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  cancelPledge(accountId: string, pledgeId: string): Promise<PledgeItem> {
    return apiRequest<PledgeItem>(`/accounts/${accountId}/pledges/${pledgeId}/cancel`, {
      method: 'PATCH',
    });
  },
  listContributions(accountId: string): Promise<ContributionItem[]> {
    return apiRequest<ContributionItem[]>(`/accounts/${accountId}/contributions`, {
      method: 'GET',
    });
  },
  recordContribution(
    accountId: string,
    payload: {
      pledgeId?: string;
      contributorType?: string;
      contributorName?: string;
      amount: string;
      paymentMethod: string;
      paymentReference?: string;
      transactionDate: string;
      notes?: string;
      idempotencyKey?: string;
    },
  ): Promise<ContributionItem> {
    return apiRequest<ContributionItem>(`/accounts/${accountId}/contributions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  reverseContribution(accountId: string, contributionId: string, reason: string): Promise<unknown> {
    return apiRequest(`/accounts/${accountId}/contributions/${contributionId}/reverse`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },
};

export const expensesApi = {
  getApprovalRule(accountId: string): Promise<ExpenseApprovalRule> {
    return apiRequest<ExpenseApprovalRule>(`/accounts/${accountId}/expenses/approval-rule`, {
      method: 'GET',
    });
  },
  upsertApprovalRule(
    accountId: string,
    payload: { requiredApprovals: number; allowSelfApproval: boolean },
  ): Promise<unknown> {
    return apiRequest(`/accounts/${accountId}/expenses/approval-rule`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  list(accountId: string): Promise<ExpenseItem[]> {
    return apiRequest<ExpenseItem[]>(`/accounts/${accountId}/expenses`, { method: 'GET' });
  },
  create(
    accountId: string,
    payload: {
      title: string;
      description: string;
      category: string;
      payee: string;
      amount: string;
      requestedPaymentDate?: string;
      idempotencyKey?: string;
    },
  ): Promise<ExpenseItem> {
    return apiRequest<ExpenseItem>(`/accounts/${accountId}/expenses`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  decide(
    accountId: string,
    expenseId: string,
    payload: { decision: 'APPROVED' | 'REJECTED'; comment?: string },
  ): Promise<ExpenseItem> {
    return apiRequest<ExpenseItem>(`/accounts/${accountId}/expenses/${expenseId}/decide`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  pay(
    accountId: string,
    expenseId: string,
    payload: { paymentMethod: string; paymentReference: string; idempotencyKey?: string },
  ): Promise<ExpenseItem> {
    return apiRequest<ExpenseItem>(`/accounts/${accountId}/expenses/${expenseId}/pay`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};

export const sharesApi = {
  getSummary(accountId: string): Promise<ShareSummary> {
    return apiRequest<ShareSummary>(`/accounts/${accountId}/shares/summary`, { method: 'GET' });
  },
  upsertConfiguration(
    accountId: string,
    payload: Record<string, unknown>,
  ): Promise<unknown> {
    return apiRequest(`/accounts/${accountId}/shares/configuration`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  listPeriods(accountId: string): Promise<InvestmentPeriodItem[]> {
    return apiRequest<InvestmentPeriodItem[]>(`/accounts/${accountId}/shares/periods`, {
      method: 'GET',
    });
  },
  createPeriod(
    accountId: string,
    payload: {
      name: string;
      durationType?: string;
      startDate: string;
      endDate?: string;
      distributionMethod?: string;
    },
  ): Promise<InvestmentPeriodItem> {
    return apiRequest<InvestmentPeriodItem>(`/accounts/${accountId}/shares/periods`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updatePeriod(
    accountId: string,
    periodId: string,
    payload: { status?: string; distributionMethod?: string },
  ): Promise<InvestmentPeriodItem> {
    return apiRequest<InvestmentPeriodItem>(`/accounts/${accountId}/shares/periods/${periodId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  listTransactions(accountId: string): Promise<ShareTransactionItem[]> {
    return apiRequest<ShareTransactionItem[]>(`/accounts/${accountId}/shares/transactions`, {
      method: 'GET',
    });
  },
  purchase(
    accountId: string,
    payload: {
      userId?: string;
      shares: string;
      paymentMethod: string;
      paymentReference?: string;
      transactionDate?: string;
      reason?: string;
      notes?: string;
      isBackdated?: boolean;
      backdateReason?: string;
      idempotencyKey?: string;
    },
  ): Promise<ShareTransactionItem> {
    return apiRequest<ShareTransactionItem>(`/accounts/${accountId}/shares/purchase`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  reviewTransaction(
    accountId: string,
    shareTxId: string,
    payload: { decision: 'APPROVED' | 'REJECTED'; reason?: string; idempotencyKey?: string },
  ): Promise<ShareTransactionItem> {
    return apiRequest<ShareTransactionItem>(
      `/accounts/${accountId}/shares/transactions/${shareTxId}/review`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },
  redeem(
    accountId: string,
    payload: {
      userId?: string;
      shares: string;
      paymentMethod: string;
      paymentReference?: string;
      reason: string;
      requestOnly?: boolean;
      idempotencyKey?: string;
    },
  ): Promise<ShareTransactionItem> {
    return apiRequest<ShareTransactionItem>(`/accounts/${accountId}/shares/redeem`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  completeRedemption(
    accountId: string,
    shareTxId: string,
    payload: { paymentMethod: string; paymentReference?: string; idempotencyKey?: string },
  ): Promise<ShareTransactionItem> {
    return apiRequest<ShareTransactionItem>(
      `/accounts/${accountId}/shares/redemptions/${shareTxId}/complete`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },
  transfer(
    accountId: string,
    payload: {
      fromUserId?: string;
      toUserId: string;
      shares: string;
      reason: string;
      requestOnly?: boolean;
      idempotencyKey?: string;
    },
  ): Promise<unknown> {
    return apiRequest(`/accounts/${accountId}/shares/transfer`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  listArrangements(accountId: string): Promise<ContributionArrangementItem[]> {
    return apiRequest<ContributionArrangementItem[]>(
      `/accounts/${accountId}/shares/arrangements`,
      { method: 'GET' },
    );
  },
  upsertArrangement(
    accountId: string,
    payload: Record<string, unknown>,
  ): Promise<unknown> {
    return apiRequest(`/accounts/${accountId}/shares/arrangements`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  listObligations(accountId: string, userId?: string): Promise<ContributionObligationItem[]> {
    const qs = userId ? `?userId=${encodeURIComponent(userId)}` : '';
    return apiRequest<ContributionObligationItem[]>(
      `/accounts/${accountId}/shares/obligations${qs}`,
      { method: 'GET' },
    );
  },
  listPayments(accountId: string): Promise<ContributionPaymentItem[]> {
    return apiRequest<ContributionPaymentItem[]>(`/accounts/${accountId}/shares/payments`, {
      method: 'GET',
    });
  },
  recordPayment(
    accountId: string,
    payload: Record<string, unknown>,
  ): Promise<ContributionPaymentItem> {
    return apiRequest<ContributionPaymentItem>(`/accounts/${accountId}/shares/payments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  verifyPayment(
    accountId: string,
    paymentId: string,
    payload: { decision: 'VERIFIED' | 'DISPUTED'; notes?: string },
  ): Promise<ContributionPaymentItem> {
    return apiRequest<ContributionPaymentItem>(
      `/accounts/${accountId}/shares/payments/${paymentId}/verify`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },
  listPenalties(accountId: string): Promise<ObligationPenaltyItem[]> {
    return apiRequest<ObligationPenaltyItem[]>(`/accounts/${accountId}/shares/penalties`, {
      method: 'GET',
    });
  },
  assessPenalties(accountId: string): Promise<{ assessedCount: number }> {
    return apiRequest(`/accounts/${accountId}/shares/penalties/assess`, { method: 'POST' });
  },
  waivePenalty(
    accountId: string,
    penaltyId: string,
    reason: string,
  ): Promise<ObligationPenaltyItem> {
    return apiRequest<ObligationPenaltyItem>(
      `/accounts/${accountId}/shares/penalties/${penaltyId}/waive`,
      { method: 'POST', body: JSON.stringify({ reason }) },
    );
  },
  disputePenalty(
    accountId: string,
    penaltyId: string,
    reason: string,
  ): Promise<ObligationPenaltyItem> {
    return apiRequest<ObligationPenaltyItem>(
      `/accounts/${accountId}/shares/penalties/${penaltyId}/dispute`,
      { method: 'POST', body: JSON.stringify({ reason }) },
    );
  },
  recordIncomeOrExpense(
    accountId: string,
    payload: {
      amount: string;
      kind: 'INCOME' | 'EXPENSE';
      description: string;
      paymentMethod: string;
      paymentReference?: string;
      idempotencyKey?: string;
    },
  ): Promise<unknown> {
    return apiRequest(`/accounts/${accountId}/shares/income-expenses`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  listDistributions(accountId: string): Promise<DistributionItem[]> {
    return apiRequest<DistributionItem[]>(`/accounts/${accountId}/shares/distributions`, {
      method: 'GET',
    });
  },
  createDistribution(
    accountId: string,
    payload: {
      investmentPeriodId?: string;
      allocationMethod?: string;
      totalIncome?: string;
      totalExpenses?: string;
      requiredReserves?: string;
      otherLiabilities?: string;
      distributedAmount?: string;
    },
  ): Promise<DistributionItem> {
    return apiRequest<DistributionItem>(`/accounts/${accountId}/shares/distributions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  approveDistribution(
    accountId: string,
    distributionId: string,
    payload: {
      paymentMethod?: string;
      paymentReference?: string;
      approveOnly?: boolean;
      idempotencyKey?: string;
    },
  ): Promise<DistributionItem> {
    return apiRequest<DistributionItem>(
      `/accounts/${accountId}/shares/distributions/${distributionId}/approve`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },
  paySettlementAllocation(
    accountId: string,
    distributionId: string,
    allocationId: string,
    payload: { paymentMethod: string; paymentReference?: string; idempotencyKey?: string },
  ): Promise<unknown> {
    return apiRequest(
      `/accounts/${accountId}/shares/distributions/${distributionId}/allocations/${allocationId}/pay`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },
  exportRegisterCsvUrl(accountId: string): string {
    return `${getApiBaseUrl()}/accounts/${accountId}/shares/export/csv`;
  },
};

export const savingsLendingApi = {
  getSavings(accountId: string): Promise<SavingsSummary> {
    return apiRequest<SavingsSummary>(`/accounts/${accountId}/savings`, { method: 'GET' });
  },
  upsertSavingsConfig(
    accountId: string,
    payload: { allowWithdrawals?: boolean; minRemainingBalance?: string },
  ): Promise<{ allowWithdrawals: boolean; minRemainingBalance: string }> {
    return apiRequest(`/accounts/${accountId}/savings/configuration`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  depositSavings(
    accountId: string,
    payload: {
      userId?: string;
      amount: string;
      paymentMethod: string;
      paymentReference?: string;
      idempotencyKey?: string;
    },
  ): Promise<unknown> {
    return apiRequest(`/accounts/${accountId}/savings/deposits`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  withdrawSavings(
    accountId: string,
    payload: {
      userId?: string;
      amount: string;
      paymentMethod: string;
      paymentReference?: string;
      idempotencyKey?: string;
    },
  ): Promise<unknown> {
    return apiRequest(`/accounts/${accountId}/savings/withdrawals`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  getLoanConfig(accountId: string): Promise<LoanConfigResponse | LoanConfigurationItem | null> {
    return apiRequest<LoanConfigResponse | LoanConfigurationItem | null>(
      `/accounts/${accountId}/loans/configuration`,
      { method: 'GET' },
    );
  },
  upsertLoanConfig(
    accountId: string,
    payload: Record<string, unknown>,
  ): Promise<LoanConfigurationItem> {
    return apiRequest<LoanConfigurationItem>(`/accounts/${accountId}/loans/configuration`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  listApplications(accountId: string): Promise<LoanApplicationItem[]> {
    return apiRequest<LoanApplicationItem[]>(`/accounts/${accountId}/loans/applications`, {
      method: 'GET',
    });
  },
  createApplication(
    accountId: string,
    payload: {
      requestedAmount: string;
      purpose: string;
      repaymentMonths: number;
      supportingInfo?: string;
      guarantorUserIds?: string[];
    },
  ): Promise<LoanApplicationItem> {
    return apiRequest<LoanApplicationItem>(`/accounts/${accountId}/loans/applications`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  withdrawApplication(accountId: string, applicationId: string): Promise<LoanApplicationItem> {
    return apiRequest<LoanApplicationItem>(
      `/accounts/${accountId}/loans/applications/${applicationId}/withdraw`,
      { method: 'POST' },
    );
  },
  reviewApplication(
    accountId: string,
    applicationId: string,
    payload: { decision: 'APPROVED' | 'REJECTED' | 'MORE_INFO_REQUIRED'; reviewNotes?: string },
  ): Promise<unknown> {
    return apiRequest(`/accounts/${accountId}/loans/applications/${applicationId}/review`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  listLoans(accountId: string): Promise<LoanItem[]> {
    return apiRequest<LoanItem[]>(`/accounts/${accountId}/loans`, { method: 'GET' });
  },
  disburseLoan(
    accountId: string,
    loanId: string,
    payload: { paymentMethod: string; paymentReference?: string; idempotencyKey?: string },
  ): Promise<LoanItem> {
    return apiRequest<LoanItem>(`/accounts/${accountId}/loans/${loanId}/disburse`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  assessInterest(accountId: string, loanId: string, idempotencyKey?: string): Promise<unknown> {
    return apiRequest(`/accounts/${accountId}/loans/${loanId}/assess-interest`, {
      method: 'POST',
      body: JSON.stringify(idempotencyKey ? { idempotencyKey } : {}),
    });
  },
  recordRepayment(
    accountId: string,
    loanId: string,
    payload: {
      amount: string;
      paymentMethod: string;
      paymentReference?: string;
      idempotencyKey?: string;
    },
  ): Promise<unknown> {
    return apiRequest(`/accounts/${accountId}/loans/${loanId}/repayments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};

export const welfareApi = {
  getSummary(accountId: string): Promise<WelfareSummary> {
    return apiRequest<WelfareSummary>(`/accounts/${accountId}/welfare/summary`, { method: 'GET' });
  },
  upsertConfig(
    accountId: string,
    payload: {
      minContributionTotal?: string;
      maxAssistanceAmount?: string | null;
      waitingPeriodDays?: number;
      allowSelfApproval?: boolean;
    },
  ): Promise<unknown> {
    return apiRequest(`/accounts/${accountId}/welfare/configuration`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  recordContribution(
    accountId: string,
    payload: {
      amount: string;
      paymentMethod: string;
      paymentReference?: string;
      notes?: string;
      idempotencyKey?: string;
    },
  ): Promise<unknown> {
    return apiRequest(`/accounts/${accountId}/welfare/contributions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  createRequest(
    accountId: string,
    payload: { title: string; description: string; requestedAmount: string },
  ): Promise<unknown> {
    return apiRequest(`/accounts/${accountId}/welfare/requests`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  reviewRequest(
    accountId: string,
    requestId: string,
    payload: { decision: 'APPROVED' | 'REJECTED'; approvedAmount?: string },
  ): Promise<unknown> {
    return apiRequest(`/accounts/${accountId}/welfare/requests/${requestId}/review`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  disburseRequest(
    accountId: string,
    requestId: string,
    payload: { paymentMethod: string; paymentReference: string; idempotencyKey?: string },
  ): Promise<unknown> {
    return apiRequest(`/accounts/${accountId}/welfare/requests/${requestId}/disburse`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};

export const reconciliationApi = {
  listStatements(accountId: string): Promise<ExternalStatementItem[]> {
    return apiRequest<ExternalStatementItem[]>(`/accounts/${accountId}/statements`, {
      method: 'GET',
    });
  },
  async uploadStatement(
    accountId: string,
    formData: FormData,
  ): Promise<StatementUploadPreview> {
    const headers: Record<string, string> = {};
    if (inMemoryAccessToken) {
      headers.Authorization = `Bearer ${inMemoryAccessToken}`;
    }
    const response = await fetch(`${getBaseUrl()}/accounts/${accountId}/statements/upload`, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: formData,
    });
    if (!response.ok) {
      throw new ApiError(response.status, await parseErrorMessage(response));
    }
    return (await response.json()) as StatementUploadPreview;
  },
  confirmImport(
    accountId: string,
    statementId: string,
    payload?: { openingBalance?: string; closingBalance?: string },
  ): Promise<ExternalStatementItem> {
    return apiRequest<ExternalStatementItem>(
      `/accounts/${accountId}/statements/${statementId}/import`,
      { method: 'POST', body: JSON.stringify(payload ?? {}) },
    );
  },
  listSessions(accountId: string): Promise<ReconciliationSessionItem[]> {
    return apiRequest<ReconciliationSessionItem[]>(
      `/accounts/${accountId}/reconciliation/sessions`,
      { method: 'GET' },
    );
  },
  createSession(
    accountId: string,
    payload: {
      statementId?: string;
      periodStart: string;
      periodEnd: string;
      openingExternalBalance?: string;
      closingExternalBalance?: string;
      notes?: string;
    },
  ): Promise<ReconciliationSessionDetail> {
    return apiRequest<ReconciliationSessionDetail>(
      `/accounts/${accountId}/reconciliation/sessions`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },
  getSessionDetail(accountId: string, sessionId: string): Promise<ReconciliationSessionDetail> {
    return apiRequest<ReconciliationSessionDetail>(
      `/accounts/${accountId}/reconciliation/sessions/${sessionId}`,
      { method: 'GET' },
    );
  },
  manualMatch(
    accountId: string,
    sessionId: string,
    payload: {
      externalTransactionId: string;
      internalTransactionId: string;
      matchedAmount?: string;
      notes?: string;
    },
  ): Promise<unknown> {
    return apiRequest(`/accounts/${accountId}/reconciliation/sessions/${sessionId}/matches/manual`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  decideMatch(
    accountId: string,
    sessionId: string,
    matchId: string,
    payload: { decision: 'CONFIRMED' | 'REJECTED' | 'DISPUTED'; reason?: string },
  ): Promise<unknown> {
    return apiRequest(
      `/accounts/${accountId}/reconciliation/sessions/${sessionId}/matches/${matchId}/decide`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },
  flagExternalDiscrepancy(
    accountId: string,
    sessionId: string,
    externalTxId: string,
    reason: string,
  ): Promise<unknown> {
    return apiRequest(
      `/accounts/${accountId}/reconciliation/sessions/${sessionId}/external/${externalTxId}/dispute`,
      { method: 'POST', body: JSON.stringify({ reason }) },
    );
  },
  completeSession(
    accountId: string,
    sessionId: string,
    payload: {
      status?: 'RECONCILED' | 'PARTIALLY_RECONCILED' | 'DISCREPANCY_DETECTED' | 'UNDER_REVIEW';
      notes?: string;
    },
  ): Promise<unknown> {
    return apiRequest(`/accounts/${accountId}/reconciliation/sessions/${sessionId}/complete`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async exportCsv(accountId: string, sessionId: string): Promise<string> {
    const headers: Record<string, string> = {};
    if (inMemoryAccessToken) {
      headers.Authorization = `Bearer ${inMemoryAccessToken}`;
    }
    const response = await fetch(
      `${getBaseUrl()}/accounts/${accountId}/reconciliation/sessions/${sessionId}/report.csv`,
      { method: 'GET', headers, credentials: 'include' },
    );
    if (!response.ok) {
      throw new ApiError(response.status, await parseErrorMessage(response));
    }
    return response.text();
  },
  async downloadStatement(accountId: string, statementId: string): Promise<Blob> {
    const headers: Record<string, string> = {};
    if (inMemoryAccessToken) {
      headers.Authorization = `Bearer ${inMemoryAccessToken}`;
    }
    const response = await fetch(
      `${getBaseUrl()}/accounts/${accountId}/statements/${statementId}/download`,
      { method: 'GET', headers, credentials: 'include' },
    );
    if (!response.ok) {
      throw new ApiError(response.status, await parseErrorMessage(response));
    }
    return response.blob();
  },
};

export const notificationsApi = {
  list(params?: { unreadOnly?: boolean; limit?: number; offset?: number }): Promise<NotificationListResponse> {
    const query = new URLSearchParams();
    if (params?.unreadOnly) query.set('unreadOnly', 'true');
    if (params?.limit !== undefined) query.set('limit', String(params.limit));
    if (params?.offset !== undefined) query.set('offset', String(params.offset));
    const qs = query.toString();
    return apiRequest<NotificationListResponse>(`/notifications${qs ? `?${qs}` : ''}`, {
      method: 'GET',
    });
  },
  getUnreadCount(): Promise<{ unreadCount: number }> {
    return apiRequest<{ unreadCount: number }>('/notifications/unread-count', { method: 'GET' });
  },
  getById(notificationId: string): Promise<NotificationItem> {
    return apiRequest<NotificationItem>(`/notifications/${notificationId}`, { method: 'GET' });
  },
  markAsRead(notificationId: string): Promise<NotificationItem> {
    return apiRequest<NotificationItem>(`/notifications/${notificationId}/read`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
  markAllAsRead(): Promise<{ updatedCount: number }> {
    return apiRequest<{ updatedCount: number }>('/notifications/read-all', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
};

export interface ContactSubmissionPayload {
  fullName: string;
  email: string;
  subject: string;
  message: string;
}

export interface ContactSubmissionResult {
  id: string;
  status: string;
  createdAt: string;
  message: string;
}

export const contactApi = {
  submit(payload: ContactSubmissionPayload): Promise<ContactSubmissionResult> {
    return apiRequest<ContactSubmissionResult>('/contact', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};
