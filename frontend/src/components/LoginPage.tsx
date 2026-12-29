import React, { useEffect, useRef, useState } from 'react';
import Alert from '@mui/material/Alert';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import {
  AuthMode,
  authErrorMessage,
  resolveLoginRedirect,
  validateAuthCredentials,
} from '../auth/authHelpers';
import { appPaths } from '../routing';
import { AppButton } from '../ui/AppButton';
import { AppTextField } from '../ui/AppTextField';

/**
 * Trang đăng nhập toàn màn hình (/login) theo bố cục split-screen 2 cột
 * của docs/template-ui/login.html & login.css, đồng bộ thương hiệu Tuvung,
 * MUI components và chế độ Sáng/Tối.
 */
export const LoginPage: React.FC = () => {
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
  const navigate = useNavigate();
  const location = useLocation();

  const redirectTo = resolveLoginRedirect(location.state, appPaths.home);

  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [resendIn, setResendIn] = useState(0);

  const twoFactorRef = useRef(twoFactor);
  twoFactorRef.current = twoFactor;

  const isRegisterStep = twoFactor?.purpose === 'register';
  const step: 'credentials' | 'otp' = twoFactor ? 'otp' : 'credentials';

  // Nếu rời trang /login khi chưa hoàn tất OTP thì huỷ challenge để tránh kẹt ở AuthModal.
  useEffect(() => {
    return () => {
      if (twoFactorRef.current) {
        cancelTwoFactor();
      }
    };
  }, [cancelTwoFactor]);

  // Mỗi khi có challenge OTP mới: xoá mã cũ và đặt bộ đếm 60s.
  useEffect(() => {
    if (!twoFactor) return;
    setCode('');
    setError('');
    setResendIn(60);
  }, [twoFactor]);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = window.setTimeout(() => setResendIn((prev) => prev - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendIn]);

  const handleBackHome = () => {
    if (twoFactor) cancelTwoFactor();
    setPassword('');
    setCode('');
    navigate(appPaths.home);
  };

  const handleSwitchMode = (nextMode: AuthMode) => {
    if (nextMode === mode) return;
    if (twoFactor) cancelTwoFactor();
    setMode(nextMode);
    setError('');
    setInfo('');
    setPassword('');
    setCode('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');

    const cleanUsername = username.trim();
    const validationError = validateAuthCredentials({
      mode,
      username: cleanUsername,
      email,
      password,
      twoFactorEnabled,
    });
    if (validationError) {
      setError(validationError);
      return;
    }

    setBusy(true);
    try {
      const outcome =
        mode === 'login'
          ? await signIn(cleanUsername, password)
          : await signUp(cleanUsername, password, email.trim());
      if (outcome === 'session') {
        setPassword('');
        navigate(redirectTo, { replace: true });
      }
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');

    if (code.length !== 6) {
      setError('Nhập đủ 6 chữ số của mã xác thực.');
      return;
    }

    setBusy(true);
    try {
      await verifyTwoFactor(code);
      setPassword('');
      setCode('');
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async () => {
    setError('');
    setInfo('');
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

  const handleBackToCredentials = () => {
    cancelTwoFactor();
    setCode('');
    setError('');
    setInfo('');
  };

  const heading =
    step === 'otp'
      ? isRegisterStep
        ? 'Xác nhận email'
        : 'Xác thực 2 lớp'
      : mode === 'login'
        ? 'Chào mừng trở lại'
        : 'Tạo tài khoản mới';

  return (
    <main className="login-section">
      <div className="login-grid">
        {/* Cột trái: Minh hoạ thương hiệu Tuvung nội bộ (ẩn trên <= 991px) */}
        <aside className="login-left" aria-label="Giới thiệu Tuvung">
          <svg
            className="login-left-pattern"
            viewBox="0 0 600 800"
            preserveAspectRatio="xMidYMid slice"
            aria-hidden="true"
          >
            {/* Họa tiết ô chữ điền (tianzige) và nét chữ Hán trang trí */}
            <g stroke="rgba(255,255,255,0.12)" strokeWidth="1.5" fill="none">
              <rect x="60" y="80" width="180" height="180" rx="12" />
              <line x1="150" y1="80" x2="150" y2="260" strokeDasharray="6 6" />
              <line x1="60" y1="170" x2="240" y2="170" strokeDasharray="6 6" />
              <line x1="60" y1="80" x2="240" y2="260" strokeDasharray="6 6" />
              <line x1="240" y1="80" x2="60" y2="260" strokeDasharray="6 6" />

              <rect x="340" y="480" width="210" height="210" rx="16" />
              <line x1="445" y1="480" x2="445" y2="690" strokeDasharray="6 6" />
              <line x1="340" y1="585" x2="550" y2="585" strokeDasharray="6 6" />
            </g>
            <text
              x="150"
              y="205"
              textAnchor="middle"
              fill="rgba(255,255,255,0.16)"
              fontSize="110"
              fontWeight="700"
            >
              文
            </text>
            <text
              x="445"
              y="625"
              textAnchor="middle"
              fill="rgba(255,255,255,0.14)"
              fontSize="128"
              fontWeight="700"
            >
              学
            </text>
            <text
              x="470"
              y="210"
              textAnchor="middle"
              fill="rgba(255,255,255,0.09)"
              fontSize="84"
              fontWeight="700"
            >
              词
            </text>
          </svg>

          <div className="login-left-content">
            <span className="login-left-badge">Tuvung · 中文词汇</span>
            <h2 className="login-left-title">Học từ vựng tiếng Trung mỗi ngày</h2>
            <p className="login-left-desc">
              Bảng tra cứu, flashcard, bút thuận, luyện đọc AI và hội thoại tương tác trong một
              không gian gọn gàng.
            </p>
          </div>
        </aside>

        {/* Cột phải: Thẻ form đăng nhập / đăng ký / OTP */}
        <section className="login-right">
          <div className="login-card">
            <div className="login-card-top">
              <AppButton
                type="button"
                variant="text"
                className="login-back-btn"
                onClick={handleBackHome}
                aria-label="Quay lại Trang chủ"
              >
                ← Quay lại Trang chủ
              </AppButton>

              <div className="login-brand">
                <span className="login-logo" aria-hidden="true">
                  文
                </span>
                <span className="login-brand-name">Tuvung</span>
              </div>
            </div>

            <div className="login-header-block">
              <h1 className="login-heading">{heading}</h1>
              <p className="login-subheading">
                {step === 'otp'
                  ? isRegisterStep
                    ? 'Nhập mã xác nhận để hoàn tất tạo tài khoản.'
                    : 'Nhập mã xác thực đã gửi tới email của bạn.'
                  : 'Lưu bài học riêng và đồng bộ tiến độ trên mọi thiết bị.'}
              </p>
            </div>

            {step === 'credentials' && (
              <div className="login-mode-switch" role="tablist" aria-label="Chế độ tài khoản">
                <AppButton
                  type="button"
                  role="tab"
                  aria-selected={mode === 'login'}
                  className={`btn login-mode-btn ${mode === 'login' ? 'active' : ''}`}
                  onClick={() => handleSwitchMode('login')}
                  disabled={busy}
                >
                  Đăng nhập
                </AppButton>
                <AppButton
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signup'}
                  className={`btn login-mode-btn ${mode === 'signup' ? 'active' : ''}`}
                  onClick={() => handleSwitchMode('signup')}
                  disabled={busy}
                >
                  Đăng ký
                </AppButton>
              </div>
            )}

            {!configured && step === 'credentials' && (
              <Alert severity="warning">
                Máy chủ API chưa sẵn sàng hoặc chưa cấu hình Supabase.
              </Alert>
            )}

            {error && <Alert severity="error">{error}</Alert>}
            {info && !error && <Alert severity="info">{info}</Alert>}

            {step === 'otp' && twoFactor ? (
              <form className="login-form" onSubmit={handleVerify} noValidate>
                <div className="auth-otp-head">
                  <span className="auth-otp-icon" aria-hidden="true">
                    📧
                  </span>
                  <div>
                    <strong>{isRegisterStep ? 'Xác nhận email đăng ký' : 'Kiểm tra email'}</strong>
                    <p>
                      Nhập mã 6 chữ số đã gửi tới <strong>{twoFactor.email}</strong>.
                    </p>
                  </div>
                </div>

                <div className="form-field">
                  <label htmlFor="login-otp" className="form-label">
                    Mã xác thực (6 chữ số) *
                  </label>
                  <AppTextField
                    id="login-otp"
                    fullWidth
                    autoFocus
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="••••••"
                    disabled={busy}
                    slotProps={{
                      htmlInput: {
                        inputMode: 'numeric',
                        autoComplete: 'one-time-code',
                        maxLength: 6,
                        'aria-label': 'Mã xác thực 6 chữ số',
                        style: {
                          textAlign: 'center',
                          fontSize: '1.35rem',
                          fontWeight: 700,
                          letterSpacing: '0.35em',
                        },
                      },
                    }}
                  />
                </div>

                <AppButton
                  type="submit"
                  className="btn btn-primary login-submit-btn"
                  fullWidth
                  disabled={busy || code.length !== 6}
                >
                  {busy ? 'Đang kiểm tra…' : isRegisterStep ? 'Xác nhận & tạo' : 'Xác nhận'}
                </AppButton>

                <div className="login-otp-actions">
                  <AppButton
                    type="button"
                    className="btn"
                    onClick={handleResend}
                    disabled={busy || resendIn > 0}
                  >
                    {resendIn > 0 ? `Gửi lại (${resendIn}s)` : 'Gửi lại mã'}
                  </AppButton>
                  <AppButton
                    type="button"
                    className="btn"
                    onClick={handleBackToCredentials}
                    disabled={busy}
                  >
                    Quay lại
                  </AppButton>
                </div>
              </form>
            ) : (
              <form className="login-form" onSubmit={handleSubmit} noValidate>
                <div className="form-field">
                  <label htmlFor="login-username" className="form-label">
                    Tên đăng nhập *
                  </label>
                  <AppTextField
                    id="login-username"
                    fullWidth
                    placeholder="vd: admin"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    autoComplete="username"
                    disabled={busy || !configured}
                  />
                </div>

                {mode === 'signup' && (
                  <div className="form-field">
                    <label htmlFor="login-email" className="form-label">
                      {twoFactorEnabled ? 'Email *' : 'Email (không bắt buộc)'}
                    </label>
                    <AppTextField
                      id="login-email"
                      type="email"
                      fullWidth
                      placeholder="ban@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      autoComplete="email"
                      disabled={busy || !configured}
                    />
                    {twoFactorEnabled && (
                      <p className="login-field-hint">
                        Mã xác nhận 6 chữ số sẽ được gửi tới email này.
                      </p>
                    )}
                  </div>
                )}

                <div className="form-field">
                  <label htmlFor="login-password" className="form-label">
                    Mật khẩu *
                  </label>
                  <AppTextField
                    id="login-password"
                    type="password"
                    fullWidth
                    placeholder="Ít nhất 6 ký tự"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    disabled={busy || !configured}
                  />
                </div>

                <AppButton
                  type="submit"
                  className="btn btn-primary login-submit-btn"
                  fullWidth
                  disabled={busy || !configured}
                >
                  {busy ? 'Đang xử lý…' : mode === 'login' ? 'Đăng nhập' : 'Tạo tài khoản'}
                </AppButton>
              </form>
            )}
          </div>
        </section>
      </div>
    </main>
  );
};
