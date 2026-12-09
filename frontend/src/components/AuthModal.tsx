import React, { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { AppButton } from '../ui/AppButton';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type AuthMode = 'login' | 'signup';

function authErrorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);

  if (/sai tên đăng nhập hoặc mật khẩu/i.test(message)) {
    return 'Sai tên đăng nhập hoặc mật khẩu.';
  }
  if (/duplicate key|23505|already exists/i.test(message)) {
    return 'Tên đăng nhập này đã có người dùng.';
  }
  if (/email này đã được dùng/i.test(message)) {
    return 'Email này đã được dùng cho tài khoản khác.';
  }
  if (/đang chờ xác thực/i.test(message)) {
    return 'Tên đăng nhập hoặc email đang chờ xác thực. Kiểm tra hộp thư hoặc thử lại sau vài phút.';
  }
  if (/nhập email hợp lệ/i.test(message)) {
    return 'Nhập email hợp lệ để nhận mã xác nhận.';
  }
  if (/tên đăng nhập vừa được người khác sử dụng/i.test(message)) {
    return 'Tên đăng nhập vừa được người khác sử dụng. Hãy chọn tên khác.';
  }
  if (/ít nhất 6 ký tự/i.test(message)) {
    return 'Mật khẩu phải có ít nhất 6 ký tự.';
  }
  if (/ít nhất 3 ký tự/i.test(message)) {
    return 'Tên đăng nhập phải có ít nhất 3 ký tự.';
  }
  if (/mã xác nhận không đúng|mã xác thực không đúng/i.test(message)) {
    return 'Mã không đúng. Kiểm tra lại email.';
  }
  if (/mã đã hết hạn|mã này đã được dùng|nhập sai quá nhiều lần/i.test(message)) {
    return 'Mã đã hết hiệu lực. Bấm "Gửi lại mã" để nhận mã mới.';
  }
  if (/phiên xác thực|phiên đăng ký/i.test(message)) {
    return 'Phiên đã hết hạn. Hãy thử lại từ đầu.';
  }
  if (/gửi được mã xác thực|gmail/i.test(message)) {
    return 'Không gửi được mã xác thực tới email. Thử lại sau ít phút.';
  }
  if (/could not find the function|does not exist/i.test(message)) {
    return 'Chưa cài đủ SQL. Hãy chạy supabase-login-users.sql và supabase-auth-2fa.sql trên Supabase.';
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
    twoFactorEnabled,
    twoFactor,
    signIn,
    signUp,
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
  const [resendIn, setResendIn] = useState(0);

  const isRegisterStep = twoFactor?.purpose === 'register';
  const step: 'credentials' | 'otp' = twoFactor ? 'otp' : 'credentials';

  useEffect(() => {
    if (isOpen) {
      setError('');
      setInfo('');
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
    if (mode === 'signup' && twoFactorEnabled && !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email.trim())) {
      setError('Nhập email hợp lệ để nhận mã xác nhận.');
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
                ? isRegisterStep
                  ? '✅ Xác nhận email'
                  : '🔐 Xác thực 2 lớp'
                : mode === 'login'
                  ? '👤 Đăng nhập'
                  : '✨ Tạo tài khoản'}
            </h2>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              {step === 'otp'
                ? isRegisterStep
                  ? 'Nhập mã xác nhận để hoàn tất tạo tài khoản.'
                  : 'Nhập mã xác thực đã gửi tới email của bạn.'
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
                  <strong>{isRegisterStep ? 'Xác nhận email đăng ký' : 'Kiểm tra email'}</strong>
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
                {busy ? 'Đang kiểm tra…' : isRegisterStep ? 'Xác nhận & tạo' : 'Xác nhận'}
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
                    {twoFactorEnabled && (
                      <p style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 4 }}>
                        Mã xác nhận sẽ gửi tới email này.
                      </p>
                    )}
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
                  ? 'Đăng ký cần email thật để nhận mã xác nhận; tài khoản chỉ được tạo sau khi nhập đúng mã.'
                  : 'Tài khoản lưu trong bảng login_users trên Supabase. Khách chỉ xem được các bài học được chia sẻ công khai.'}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
