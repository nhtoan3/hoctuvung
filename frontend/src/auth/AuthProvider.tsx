import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { AuthUser } from '../types';
import {
  checkHealth,
  clearStoredSession,
  loginUser,
  readStoredSession,
  registerUser,
  saveStoredSession,
} from '../utils/apiClient';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  /** API + Supabase phía server đã sẵn sàng chưa. */
  configured: boolean;
  isAdmin: boolean;
  signIn: (username: string, password: string) => Promise<void>;
  signUp: (username: string, password: string, email: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(true);

  // Khôi phục phiên đăng nhập đã lưu trên máy (user + token API).
  useEffect(() => {
    const stored = readStoredSession();
    if (stored) setUser(stored.user);
    setLoading(false);

    const handleExpired = () => setUser(null);
    window.addEventListener('tuvung:session-expired', handleExpired);

    let cancelled = false;
    checkHealth()
      .then((health) => {
        if (!cancelled) setConfigured(Boolean(health.ok && health.configured));
      })
      .catch(() => {
        if (!cancelled) setConfigured(false);
      });

    return () => {
      cancelled = true;
      window.removeEventListener('tuvung:session-expired', handleExpired);
    };
  }, []);

  const signIn = useCallback(async (username: string, password: string) => {
    const session = await loginUser(username, password);
    saveStoredSession(session);
    setUser(session.user);
  }, []);

  const signUp = useCallback(
    async (username: string, password: string, email: string) => {
      const session = await registerUser(username, password, email);
      saveStoredSession(session);
      setUser(session.user);
    },
    []
  );

  const signOut = useCallback(async () => {
    clearStoredSession();
    setUser(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      configured,
      isAdmin: user?.role === 'admin',
      signIn,
      signUp,
      signOut,
    }),
    [user, loading, configured, signIn, signUp, signOut]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth phải được dùng bên trong AuthProvider');
  return ctx;
}
