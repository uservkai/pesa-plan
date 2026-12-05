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
