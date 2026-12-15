'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import {
  apiFetch,
  refreshSession,
  setAccessToken,
  setSessionHandlers,
} from '@/lib/api-client';
import type {
  AuthResponse,
  AuthUser,
  LoginInput,
  RegisterInput,
} from '@/lib/auth-types';

export type AuthStatus = 'loading' | 'signed-in' | 'signed-out';

interface AuthContextValue {
  user: AuthUser | null;
  status: AuthStatus;
  login: (input: LoginInput) => Promise<AuthUser>;
  register: (input: RegisterInput) => Promise<AuthUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');

  useEffect(() => {
    setSessionHandlers({
      onRefreshed: (refreshedUser) => {
        setUser(refreshedUser);
        setStatus('signed-in');
      },
      onExpired: () => {
        setAccessToken(null);
        setUser(null);
        setStatus('signed-out');
        router.replace('/login');
      },
    });

    return () => {
      setSessionHandlers({});
    };
  }, [router]);

  useEffect(() => {
    let active = true;

    void refreshSession({ notifyExpired: false }).then((session) => {
      if (!active) {
        return;
      }
      if (session) {
        setUser(session.user);
        setStatus('signed-in');
      } else {
        setAccessToken(null);
        setUser(null);
        setStatus('signed-out');
      }
    });

    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (input: LoginInput): Promise<AuthUser> => {
    const data = await apiFetch<AuthResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
      skipAuth: true,
      skipRefreshOn401: true,
    });
    setAccessToken(data.accessToken);
    setUser(data.user);
    setStatus('signed-in');
    return data.user;
  }, []);

  const register = useCallback(
    async (input: RegisterInput): Promise<AuthUser> => {
      const data = await apiFetch<AuthResponse>('/auth/register', {
        method: 'POST',
        body: JSON.stringify(input),
        skipAuth: true,
        skipRefreshOn401: true,
      });
      setAccessToken(data.accessToken);
      setUser(data.user);
      setStatus('signed-in');
      return data.user;
    },
    [],
  );

  const logout = useCallback(async (): Promise<void> => {
    try {
      await apiFetch<void>('/auth/logout', {
        method: 'POST',
        skipAuth: true,
        skipRefreshOn401: true,
      });
    } catch {
      // Clear local session regardless of server/network outcome.
    } finally {
      setAccessToken(null);
      setUser(null);
      setStatus('signed-out');
      router.replace('/login');
    }
  }, [router]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      status,
      login,
      register,
      logout,
    }),
    [user, status, login, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
