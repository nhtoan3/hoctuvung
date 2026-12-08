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
  if (/ít nhất 6 ký tự/i.test(message)) {
    return 'Mật khẩu phải có ít nhất 6 ký tự.';
  }
  if (/ít nhất 3 ký tự/i.test(message)) {
    return 'Tên đăng nhập phải có ít nhất 3 ký tự.';
  }
  if (/could not find the function|does not exist/i.test(message)) {
    return 'Chưa cài bảng login_users. Hãy chạy file supabase-login-users.sql trên Supabase trước.';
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
  const { configured, signIn, signUp } = useAuth();

  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => {
    if (isOpen) {
      setError('');
      setInfo('');
      setPassword('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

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
      if (mode === 'login') {
        await signIn(cleanUsername, password);
        onClose();
      } else {
        await signUp(cleanUsername, password, email.trim());
        onClose();
      }
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop open"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-dialog" role="dialog" aria-modal="true" style={{ maxWidth: 480 }}>
        <div className="modal-header">
          <div>
            <h2 style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}>
              {mode === 'login' ? '👤 Đăng nhập' : '✨ Tạo tài khoản'}
            </h2>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              Lưu bài học riêng và đồng bộ trên mọi thiết bị.
            </p>
          </div>
          <button className="modal-close-btn" onClick={onClose} title="Đóng">
            ✕
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {!configured && (
            <div className="auth-message error">
              Máy chủ API chưa sẵn sàng. Kiểm tra backend hoặc biến môi trường trên Render.
            </div>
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
                  Email (không bắt buộc)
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
              {busy
                ? '⏳ Đang xử lý...'
                : mode === 'login'
                  ? 'Đăng nhập'
                  : 'Tạo tài khoản'}
            </AppButton>
          </form>

          <p style={{ fontSize: '0.76rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
            Tài khoản lưu trong bảng <code>login_users</code> trên Supabase. Khách chỉ xem được các
            bài học được chia sẻ công khai.
          </p>
        </div>
      </div>
    </div>
  );
};
