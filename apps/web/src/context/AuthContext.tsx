import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { authApi, groupsApi, setAccessToken, usersApi } from '../services/apiClient';
import type { GroupSummary, UserProfile } from '../types/api';

interface AuthContextValue {
  user: UserProfile | null;
  groups: GroupSummary[];
  activeGroup: GroupSummary | null;
  initializing: boolean;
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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [initializing, setInitializing] = useState(true);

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

  useEffect(() => {
    let active = true;
    async function bootstrapSession() {
      try {
        const auth = await authApi.refresh();
        if (!active) return;
        setAccessToken(auth.accessToken);
        setUser(auth.user);
        try {
          const list = await groupsApi.listMyGroups();
          if (!active) return;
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
      } catch {
        if (!active) return;
        setAccessToken(null);
        setUser(null);
        setGroups([]);
        setActiveGroupId(null);
      } finally {
        if (active) {
          setInitializing(false);
        }
      }
    }

    void bootstrapSession();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const auth = await authApi.login({ email, password });
      setAccessToken(auth.accessToken);
      setUser(auth.user);
      await refreshGroups();
    },
    [refreshGroups],
  );

  const register = useCallback(
    async (payload: { fullName: string; email: string; phone?: string; password: string }) => {
      const auth = await authApi.register(payload);
      setAccessToken(auth.accessToken);
      setUser(auth.user);
      await refreshGroups();
    },
    [refreshGroups],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      setAccessToken(null);
      setUser(null);
      setGroups([]);
      setActiveGroupId(null);
    }
  }, []);

  const logoutAll = useCallback(async () => {
    try {
      await authApi.logoutAll();
    } finally {
      setAccessToken(null);
      setUser(null);
      setGroups([]);
      setActiveGroupId(null);
    }
  }, []);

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
