import { getApiBaseUrl } from '../config/env';
import type {
  AuthResponse,
  GroupInvitation,
  GroupMember,
  GroupSummary,
  MembershipRequestItem,
  RoleSummary,
  UserProfile,
  UserSessionInfo,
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

async function parseErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown; message?: unknown };
    const raw = body.error ?? body.message;
    if (Array.isArray(raw)) {
      return raw.join(', ');
    }
    if (typeof raw === 'string' && raw.trim()) {
      return raw;
    }
  } catch {
    // ignore JSON parse errors
  }
  return `Request failed with HTTP ${response.status}`;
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
    throw new ApiError(response.status, await parseErrorMessage(response));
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
  }): Promise<AuthResponse> {
    return apiRequest<AuthResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
      skipAuthRefresh: true,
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
