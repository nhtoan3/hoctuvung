import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { AppButton } from '../ui/AppButton';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type AuthMode = 'login' | 'signup';

const GOOGLE_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

let googleScriptPromise: Promise<void> | null = null;

/** Nạp Google Identity Services một lần cho cả phiên trình duyệt. */
function loadGoogleScript(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();

  if (!googleScriptPromise) {
    googleScriptPromise = new Promise<void>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>('script[data-google-gsi]');
      if (existing) {
        existing.addEventListener('load', () => resolve());
        existing.addEventListener('error', () => reject(new Error('google script error')));
        return;
      }

      const script = document.createElement('script');
      script.src = GOOGLE_SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      script.dataset.googleGsi = 'true';
      script.onload = () => resolve();
      script.onerror = () => {
        googleScriptPromise = null;
        reject(new Error('google script error'));
      };
      document.head.appendChild(script);
    });
  }

  return googleScriptPromise;
}

function authErrorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);

  if (/sai tên đăng nhập hoặc mật khẩu/i.test(message)) {
    return 'Sai tên đăng nhập hoặc mật khẩu.';
  }
  if (/duplicate key|23505|already exists/i.test(message)) {
    return 'Tên đăng nhập này đã có người dùng.';
  }
  if (/ít nhất 6 ký tự/i.test(message)) {
    return 'Mật khẩu phải có ít nhất 6 ký tự.';
  }
  if (/ít nhất 3 ký tự/i.test(message)) {
    return 'Tên đăng nhập phải có ít nhất 3 ký tự.';
  }
  if (/mã xác thực không đúng/i.test(message)) {
    return 'Mã xác thực không đúng. Kiểm tra lại email.';
  }
  if (/mã đã hết hạn|mã này đã được dùng|nhập sai quá nhiều lần/i.test(message)) {
    return 'Mã đã hết hiệu lực. Bấm "Gửi lại mã" để nhận mã mới.';
  }
  if (/phiên xác thực/i.test(message)) {
    return 'Phiên xác thực đã hết hạn. Hãy đăng nhập lại.';
  }
  if (/chưa cấu hình google|google_client_id/i.test(message)) {
    return 'Máy chủ chưa cấu hình đăng nhập Google.';
  }
  if (/không xác minh được tài khoản google/i.test(message)) {
    return 'Không xác minh được tài khoản Google. Thử đăng nhập lại.';
  }
  if (/gửi được mã xác thực|gmail/i.test(message)) {
    return 'Không gửi được mã xác thực tới email. Thử lại sau ít phút.';
  }
  if (/could not find the function|does not exist/i.test(message)) {
    return 'Chưa cài đủ SQL. Hãy chạy supabase-login-users.sql và supabase-google-auth.sql trên Supabase.';
  }
  if (/supabase chưa được cấu hình|máy chủ chưa cấu hình/i.test(message)) {
    return 'Máy chủ chưa cấu hình Supabase. Kiểm tra biến môi trường backend.';
  }
  if (/không kết nối được máy chủ api/i.test(message)) {
    return 'Không kết nối được máy chủ API. Kiểm tra backend hoặc VITE_API_URL.';
  }
  return message;
}

export const AuthModal: React.FC<AuthModalProps> = ({ isOpen, onClose }) => {
  const {
    configured,
    googleClientId,
    twoFactorEnabled,
    twoFactor,
    signIn,
    signUp,
    signInWithGoogle,
    verifyTwoFactor,
    resendTwoFactor,
    cancelTwoFactor,
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [googleError, setGoogleError] = useState('');
  const [resendIn, setResendIn] = useState(0);

  const googleSlotRef = useRef<HTMLDivElement | null>(null);
  const googleHandlerRef = useRef<(credential: string) => void>(() => {});
  const step: 'credentials' | 'otp' = twoFactor ? 'otp' : 'credentials';

  useEffect(() => {
    if (isOpen) {
      setError('');
      setInfo('');
      setGoogleError('');
      setPassword('');
      setCode('');
    }
  }, [isOpen]);

  // Mỗi khi có phiên 2FA mới: xoá mã cũ, bật đếm ngược gửi lại.
  useEffect(() => {
    if (!twoFactor) return;
    setCode('');
    setError('');
    setResendIn(60);
  }, [twoFactor]);

  // Đếm ngược nút gửi lại mã.
  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = window.setTimeout(() => setResendIn((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendIn]);

  // Luôn dùng handler mới nhất mà không cần khởi tạo lại Google.
  useEffect(() => {
    googleHandlerRef.current = (credential: string) => {
      void handleGoogleCredential(credential);
    };
  });

  // Hiện nút Google Identity Services khi backend đã cấu hình.
  useEffect(() => {
    if (!isOpen || !googleClientId || step !== 'credentials') return;
    const mount = googleSlotRef.current;
    if (!mount) return;

    let cancelled = false;
    setGoogleError('');

    loadGoogleScript()
      .then(() => {
        if (cancelled || !mount || !window.google?.accounts?.id) return;
        window.google.accounts.id.initialize({
          client_id: googleClientId,
          callback: (response) => googleHandlerRef.current(response.credential),
        });
        mount.innerHTML = '';
        const width = Math.round(mount.getBoundingClientRect().width) || 320;
        window.google.accounts.id.renderButton(mount, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'rectangular',
          logo_alignment: 'left',
          locale: 'vi',
          width: Math.min(400, Math.max(220, width)),
        });
      })
      .catch(() => {
        if (!cancelled) setGoogleError('Không tải được Google. Kiểm tra kết nối mạng.');
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, googleClientId, step]);

  if (!isOpen) return null;

  const close = () => {
    if (twoFactor) cancelTwoFactor();
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');

    const cleanUsername = username.trim();
    if (!cleanUsername) {
      setError('Vui lòng nhập tên đăng nhập.');
      return;
    }
    if (password.length < 6) {
      setError('Mật khẩu phải có ít nhất 6 ký tự.');
      return;
    }

    setBusy(true);
    try {
      const outcome =
        mode === 'login'
          ? await signIn(cleanUsername, password)
          : await signUp(cleanUsername, password, email.trim());
      if (outcome === 'session') onClose();
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  async function handleGoogleCredential(credential: string) {
    setError('');
    setInfo('');
    setGoogleError('');
    setBusy(true);
    try {
      const outcome = await signInWithGoogle(credential);
      if (outcome === 'session') onClose();
    } catch (err) {
      setGoogleError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (code.length !== 6) {
      setError('Nhập đủ 6 chữ số của mã xác thực.');
      return;
    }

    setBusy(true);
    try {
      await verifyTwoFactor(code);
      onClose();
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async () => {
    setError('');
    setBusy(true);
    try {
      await resendTwoFactor();
      setInfo('Đã gửi lại mã mới.');
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleBack = () => {
    cancelTwoFactor();
    setCode('');
    setError('');
    setInfo('');
  };

  return (
    <div
      className="modal-backdrop open"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="modal-dialog" role="dialog" aria-modal="true" style={{ maxWidth: 480 }}>
        <div className="modal-header">
          <div>
            <h2 style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}>
              {step === 'otp'
                ? '🔐 Xác thực 2 lớp'
                : mode === 'login'
                  ? '👤 Đăng nhập'
                  : '✨ Tạo tài khoản'}
            </h2>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              {step === 'otp'
                ? 'Nhập mã xác thực đã gửi tới email của bạn.'
                : 'Lưu bài học riêng và đồng bộ trên mọi thiết bị.'}
            </p>
          </div>
          <button className="modal-close-btn" onClick={close} title="Đóng">
            ✕
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {!configured && step === 'credentials' && (
            <div className="auth-message error">
              Máy chủ API chưa sẵn sàng. Kiểm tra backend hoặc biến môi trường trên Render.
            </div>
          )}

          {step === 'otp' && twoFactor ? (
            <form className="auth-form" onSubmit={handleVerify}>
              <div className="auth-otp-head">
                <span className="auth-otp-icon" aria-hidden="true">
                  📧
                </span>
                <div>
                  <strong>Kiểm tra email</strong>
                  <p>
                    Mã gồm 6 chữ số đã gửi tới <strong>{twoFactor.email}</strong>.
                  </p>
                </div>
              </div>

              <input
                className="otp-input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="••••••"
                aria-label="Mã xác thực 6 chữ số"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                disabled={busy}
                autoFocus
              />

              {error && <div className="auth-message error">{error}</div>}
              {info && !error && <div className="auth-message info">{info}</div>}

              <AppButton
                type="submit"
                className="btn btn-primary"
                style={{ padding: '10px 14px', fontWeight: 700 }}
                disabled={busy || code.length !== 6}
              >
                {busy ? 'Đang kiểm tra…' : 'Xác nhận'}
              </AppButton>

              <div className="otp-actions">
                <AppButton
                  type="button"
                  className="btn"
                  onClick={handleResend}
                  disabled={busy || resendIn > 0}
                >
                  {resendIn > 0 ? `Gửi lại (${resendIn}s)` : 'Gửi lại mã'}
                </AppButton>
                <AppButton type="button" className="btn" onClick={handleBack} disabled={busy}>
                  Quay lại
                </AppButton>
              </div>
            </form>
          ) : (
            <>
              {googleClientId && (
                <>
                  <div className="auth-google-slot" ref={googleSlotRef} />
                  {googleError && <div className="auth-message error">{googleError}</div>}
                  <div className="auth-divider">hoặc dùng tài khoản</div>
                </>
              )}

              <div className="auth-tabs">
                <AppButton
                  type="button"
                  className={`btn ${mode === 'login' ? 'active' : ''}`}
                  onClick={() => {
                    setMode('login');
                    setError('');
                    setInfo('');
                  }}
                >
                  Đăng nhập
                </AppButton>
                <AppButton
                  type="button"
                  className={`btn ${mode === 'signup' ? 'active' : ''}`}
                  onClick={() => {
                    setMode('signup');
                    setError('');
                    setInfo('');
                  }}
                >
                  Đăng ký
                </AppButton>
              </div>

              <form className="auth-form" onSubmit={handleSubmit}>
                <div>
                  <label className="auth-label" htmlFor="auth-username">
                    Tên đăng nhập
                  </label>
                  <input
                    id="auth-username"
                    type="text"
                    className="preview-input"
                    style={{ width: '100%', padding: '9px 11px' }}
                    placeholder="vd: admin"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    autoComplete="username"
                    disabled={!configured || busy}
                  />
                </div>

                {mode === 'signup' && (
                  <div>
                    <label className="auth-label" htmlFor="auth-email">
                      Email {twoFactorEnabled ? '' : '(không bắt buộc)'}
                    </label>
                    <input
                      id="auth-email"
                      type="email"
                      className="preview-input"
                      style={{ width: '100%', padding: '9px 11px' }}
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      autoComplete="email"
                      disabled={!configured || busy}
                    />
                  </div>
                )}

                <div>
                  <label className="auth-label" htmlFor="auth-password">
                    Mật khẩu
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    className="preview-input"
                    style={{ width: '100%', padding: '9px 11px' }}
                    placeholder="Ít nhất 6 ký tự"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    disabled={!configured || busy}
                  />
                </div>

                {error && <div className="auth-message error">{error}</div>}
                {info && <div className="auth-message info">{info}</div>}

                <AppButton
                  type="submit"
                  className="btn btn-primary"
                  style={{ padding: '10px 14px', fontWeight: 700 }}
                  disabled={!configured || busy}
                >
                  {busy ? 'Đang xử lý…' : mode === 'login' ? 'Đăng nhập' : 'Tạo tài khoản'}
                </AppButton>
              </form>

              <p style={{ fontSize: '0.76rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                {twoFactorEnabled
                  ? 'Tài khoản cần có email để nhận mã xác thực khi đăng nhập.'
                  : 'Tài khoản lưu trong bảng login_users trên Supabase. Khách chỉ xem được các bài học được chia sẻ công khai.'}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
