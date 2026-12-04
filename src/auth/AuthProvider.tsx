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
  AUTH_SESSION_KEY,
  getSupabaseClient,
  loginUser,
  registerUser,
} from '../utils/supabaseClient';

const SESSION_KEY = AUTH_SESSION_KEY;

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  configured: boolean;
  isAdmin: boolean;
  signIn: (username: string, password: string) => Promise<void>;
  signUp: (username: string, password: string, email: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function isValidUser(value: unknown): value is AuthUser {
  if (!value || typeof value !== 'object') return false;
  const u = value as Record<string, unknown>;
  return typeof u.id === 'string' && typeof u.username === 'string';
}

function readSession(): AuthUser | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isValidUser(parsed)) return null;
    return {
      id: parsed.id,
      username: parsed.username,
      email: parsed.email || '',
      role: parsed.role === 'admin' ? 'admin' : 'user',
    };
  } catch {
    return null;
  }
}

function writeSession(user: AuthUser | null) {
  try {
    if (user) {
      localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // Bỏ qua lỗi quota / chế độ riêng tư.
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const client = useMemo(() => getSupabaseClient(), []);
  const configured = Boolean(client);

  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  // Khôi phục phiên đăng nhập từ localStorage.
  useEffect(() => {
    setUser(readSession());
    setLoading(false);
  }, []);

  const signIn = useCallback(async (username: string, password: string) => {
    const loggedIn = await loginUser(username, password);
    writeSession(loggedIn);
    setUser(loggedIn);
  }, []);

  const signUp = useCallback(
    async (username: string, password: string, email: string) => {
      const created = await registerUser(username, password, email);
      writeSession(created);
      setUser(created);
    },
    []
  );

  const signOut = useCallback(async () => {
    writeSession(null);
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
