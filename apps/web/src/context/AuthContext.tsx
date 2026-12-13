import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  authApi,
  groupsApi,
  isAuthRejectionError,
  setAccessToken,
  setSessionInvalidatedListener,
  usersApi,
} from '../services/apiClient';
import type { GroupSummary, UserProfile } from '../types/api';

interface AuthContextValue {
  user: UserProfile | null;
  groups: GroupSummary[];
  activeGroup: GroupSummary | null;
  initializing: boolean;
  sessionError?: string | null;
  retrySession?: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (payload: {
    fullName: string;
    email: string;
    phone?: string;
    password: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  refreshUser: () => Promise<void>;
  refreshGroups: (preferredGroupId?: string) => Promise<GroupSummary[]>;
  switchGroup: (groupId: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const TRANSIENT_REFRESH_RETRIES = 1;
const TRANSIENT_RETRY_DELAY_MS = 150;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  const clearAuthState = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    setGroups([]);
    setActiveGroupId(null);
  }, []);

  const refreshGroups = useCallback(
    async (preferredGroupId?: string): Promise<GroupSummary[]> => {
      const list = await groupsApi.listMyGroups();
      setGroups(list);
      setActiveGroupId((prevId) => {
        const targetId = preferredGroupId ?? prevId;
        if (targetId && list.some((g) => g.id === targetId)) {
          return targetId;
        }
        return list[0]?.id ?? null;
      });
      return list;
    },
    [],
  );

  const restoreSession = useCallback(async () => {
    setSessionError(null);
    let lastError: unknown = null;

    for (let attempt = 0; attempt <= TRANSIENT_REFRESH_RETRIES; attempt += 1) {
      try {
        const auth = await authApi.refresh();
        if (!mountedRef.current) return;
        setAccessToken(auth.accessToken);
        setUser(auth.user);
        setSessionError(null);
        try {
          const list = await groupsApi.listMyGroups();
          if (!mountedRef.current) return;
          setGroups(list);
          setActiveGroupId((prevId) => {
            if (prevId && list.some((g) => g.id === prevId)) {
              return prevId;
            }
            return list[0]?.id ?? null;
          });
        } catch {
          // Keep authenticated session if group list fetch transiently fails
        }
        return;
      } catch (err) {
        lastError = err;
        if (isAuthRejectionError(err)) {
          if (!mountedRef.current) return;
          clearAuthState();
          setSessionError(null);
          return;
        }
        if (attempt < TRANSIENT_REFRESH_RETRIES) {
          await new Promise((resolve) => setTimeout(resolve, TRANSIENT_RETRY_DELAY_MS));
          if (!mountedRef.current) return;
        }
      }
    }

    if (!mountedRef.current) return;
    if (lastError) {
      // Transient network/server failure: do not treat as an invalid or logged-out session
      setSessionError(
        'Unable to verify your session due to a temporary network or server issue. Please try again.',
      );
    }
  }, [clearAuthState]);

  useEffect(() => {
    mountedRef.current = true;
    setSessionInvalidatedListener(() => {
      if (!mountedRef.current) return;
      clearAuthState();
      setSessionError(null);
    });

    async function bootstrapSession() {
      try {
        await restoreSession();
      } finally {
        if (mountedRef.current) {
          setInitializing(false);
        }
      }
    }

    void bootstrapSession();
    return () => {
      mountedRef.current = false;
      setSessionInvalidatedListener(null);
    };
  }, [clearAuthState, restoreSession]);

  const retrySession = useCallback(async () => {
    setInitializing(true);
    try {
      await restoreSession();
    } finally {
      if (mountedRef.current) {
        setInitializing(false);
      }
    }
  }, [restoreSession]);

  const login = useCallback(
    async (email: string, password: string) => {
      const auth = await authApi.login({ email, password });
      setAccessToken(auth.accessToken);
      setUser(auth.user);
      setSessionError(null);
      await refreshGroups();
    },
    [refreshGroups],
  );

  const register = useCallback(
    async (payload: { fullName: string; email: string; phone?: string; password: string }) => {
      const auth = await authApi.register(payload);
      setAccessToken(auth.accessToken);
      setUser(auth.user);
      setSessionError(null);
      await refreshGroups();
    },
    [refreshGroups],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      clearAuthState();
      setSessionError(null);
    }
  }, [clearAuthState]);

  const logoutAll = useCallback(async () => {
    try {
      await authApi.logoutAll();
    } finally {
      clearAuthState();
      setSessionError(null);
    }
  }, [clearAuthState]);

  const refreshUser = useCallback(async () => {
    const profile = await usersApi.getMe();
    setUser(profile);
  }, []);

  const switchGroup = useCallback(async (groupId: string) => {
    const switched = await groupsApi.switchGroup(groupId);
    setActiveGroupId(switched.id);
    setGroups((prev) => prev.map((g) => (g.id === switched.id ? { ...g, ...switched } : g)));
  }, []);

  const activeGroup = groups.find((g) => g.id === activeGroupId) ?? null;

  return (
    <AuthContext.Provider
      value={{
        user,
        groups,
        activeGroup,
        initializing,
        sessionError,
        retrySession,
        login,
        register,
        logout,
        logoutAll,
        refreshUser,
        refreshGroups,
        switchGroup,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
