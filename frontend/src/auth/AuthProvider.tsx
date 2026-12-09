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
  AuthResult,
  OtpPurpose,
  checkHealth,
  clearStoredSession,
  isTwoFactorChallenge,
  loginUser,
  readStoredSession,
  registerUser,
  resendRegistration as resendRegistrationRequest,
  resendTwoFactor as resendTwoFactorRequest,
  saveStoredSession,
  verifyRegistration as verifyRegistrationRequest,
  verifyTwoFactor as verifyTwoFactorRequest,
} from '../utils/apiClient';

/** Bước nhập mã 6 số (2FA khi đăng nhập, hoặc xác nhận email khi đăng ký). */
export interface TwoFactorState {
  /** 'login' = xác thực 2 lớp, 'register' = xác nhận email đăng ký. */
  purpose: OtpPurpose;
  challengeId: string;
  /** Email đã ẩn bớt, ví dụ n****n@gmail.com. */
  email: string;
}

/** 'session' = đã đăng nhập xong, '2fa' = cần nhập mã xác thực. */
export type AuthOutcome = 'session' | '2fa';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  /** API + Supabase phía server đã sẵn sàng chưa. */
  configured: boolean;
  isAdmin: boolean;
  /** Backend đã cấu hình email để gửi mã xác thực. */
  twoFactorEnabled: boolean;
  twoFactor: TwoFactorState | null;
  signIn: (username: string, password: string) => Promise<AuthOutcome>;
  signUp: (username: string, password: string, email: string) => Promise<AuthOutcome>;
  verifyTwoFactor: (code: string) => Promise<void>;
  resendTwoFactor: () => Promise<void>;
  cancelTwoFactor: () => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);
  const [twoFactor, setTwoFactor] = useState<TwoFactorState | null>(null);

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
        if (cancelled) return;
        setConfigured(Boolean(health.ok && health.configured));
        setTwoFactorEnabled(Boolean(health.twoFactor));
      })
      .catch(() => {
        if (!cancelled) setConfigured(false);
      });

    return () => {
      cancelled = true;
      window.removeEventListener('tuvung:session-expired', handleExpired);
    };
  }, []);

  const applyResult = useCallback((result: AuthResult): AuthOutcome => {
    if (isTwoFactorChallenge(result)) {
      setTwoFactor({
        purpose: result.purpose === 'register' ? 'register' : 'login',
        challengeId: result.challengeId,
        email: result.email,
      });
      return '2fa';
    }

    saveStoredSession(result);
    setUser(result.user);
    setTwoFactor(null);
    return 'session';
  }, []);

  const signIn = useCallback(
    async (username: string, password: string) =>
      applyResult(await loginUser(username, password)),
    [applyResult]
  );

  const signUp = useCallback(
    async (username: string, password: string, email: string) =>
      applyResult(await registerUser(username, password, email)),
    [applyResult]
  );

  const verifyTwoFactor = useCallback(
    async (code: string) => {
      if (!twoFactor) {
        throw new Error('Phiên xác thực đã hết hạn. Hãy đăng nhập lại.');
      }
      const session =
        twoFactor.purpose === 'register'
          ? await verifyRegistrationRequest(twoFactor.challengeId, code)
          : await verifyTwoFactorRequest(twoFactor.challengeId, code);
      saveStoredSession(session);
      setUser(session.user);
      setTwoFactor(null);
    },
    [twoFactor]
  );

  const resendTwoFactor = useCallback(async () => {
    if (!twoFactor) {
      throw new Error('Phiên xác thực đã hết hạn. Hãy đăng nhập lại.');
    }
    const challenge =
      twoFactor.purpose === 'register'
        ? await resendRegistrationRequest(twoFactor.challengeId)
        : await resendTwoFactorRequest(twoFactor.challengeId);
    setTwoFactor({
      purpose: twoFactor.purpose,
      challengeId: challenge.challengeId,
      email: challenge.email,
    });
  }, [twoFactor]);

  const cancelTwoFactor = useCallback(() => setTwoFactor(null), []);

  const signOut = useCallback(async () => {
    clearStoredSession();
    setUser(null);
    setTwoFactor(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      configured,
      isAdmin: user?.role === 'admin',
      twoFactorEnabled,
      twoFactor,
      signIn,
      signUp,
      verifyTwoFactor,
      resendTwoFactor,
      cancelTwoFactor,
      signOut,
    }),
    [
      user,
      loading,
      configured,
      twoFactorEnabled,
      twoFactor,
      signIn,
      signUp,
      verifyTwoFactor,
      resendTwoFactor,
      cancelTwoFactor,
      signOut,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth phải được dùng bên trong AuthProvider');
  return ctx;
}
