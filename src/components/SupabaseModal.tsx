import React, { useEffect, useState } from 'react';
import {
  clearSupabaseConfig,
  getSupabaseConfig,
  saveSupabaseConfig,
} from '../utils/supabaseClient';
// Dùng chung một nguồn SQL với file schema ở root để tránh lệch nội dung.
import schemaSql from '../../supabase-login-users.sql?raw';

interface SupabaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  isLoggedIn: boolean;
}

const SQL_SNIPPET = schemaSql;

export const SupabaseModal: React.FC<SupabaseModalProps> = ({
  isOpen,
  onClose,
  isLoggedIn,
}) => {
  const [url, setUrl] = useState('');
  const [anonKey, setAnonKey] = useState('');
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [showSql, setShowSql] = useState(false);

  const hasEnvConfig = Boolean(
    import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY
  );

  useEffect(() => {
    if (isOpen) {
      const cfg = getSupabaseConfig();
      setUrl(cfg.url);
      setAnonKey(cfg.anonKey);
      setMessage(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSave = () => {
    setMessage(null);
    if (!url.trim() || !anonKey.trim()) {
      setMessage({ type: 'err', text: 'Vui lòng nhập đủ Supabase URL và Anon Key.' });
      return;
    }

    try {
      if (!hasEnvConfig) {
        saveSupabaseConfig(url, anonKey);
        setMessage({ type: 'ok', text: 'Đã lưu cấu hình. Đang tải lại trang...' });
        window.setTimeout(() => window.location.reload(), 700);
      } else {
        setMessage({
          type: 'ok',
          text: 'Đang dùng cấu hình Supabase từ biến môi trường (Secrets / .env).',
        });
      }
    } catch {
      setMessage({ type: 'err', text: 'Không thể lưu cấu hình vào trình duyệt.' });
    }
  };

  const handleDisconnect = () => {
    clearSupabaseConfig();
    setUrl('');
    setAnonKey('');
    setMessage({ type: 'ok', text: 'Đã ngắt kết nối. Đang tải lại trang...' });
    window.setTimeout(() => window.location.reload(), 700);
  };

  return (
    <div
      className="modal-backdrop open"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-dialog" role="dialog" aria-modal="true" style={{ maxWidth: 680 }}>
        <div className="modal-header">
          <div>
            <h2 style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}>
              ☁️ Cấu hình Supabase
            </h2>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              Cần thiết để đăng nhập, chia sẻ bài công khai và đồng bộ dữ liệu.
            </p>
          </div>
          <button className="modal-close-btn" onClick={onClose} title="Đóng">
            ✕
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {hasEnvConfig && (
            <div className="auth-message info">
              ✅ Đang dùng cấu hình Supabase từ biến môi trường (Secrets / .env).
            </div>
          )}

          {isLoggedIn && !hasEnvConfig && (
            <div className="auth-message error">
              ⚠️ Đổi project Supabase sẽ đăng xuất tài khoản hiện tại. Dữ liệu trên project cũ
              vẫn được giữ nguyên.
            </div>
          )}

          <div>
            <label className="auth-label" htmlFor="supabase-url">
              Project URL (Settings → API → Project URL)
            </label>
            <input
              id="supabase-url"
              type="text"
              className="preview-input"
              style={{ width: '100%', padding: '8px 10px' }}
              placeholder="https://xxxxx.supabase.co"
              value={url}
              disabled={hasEnvConfig}
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>

          <div>
            <label className="auth-label" htmlFor="supabase-key">
              Anon Public Key (Settings → API → anon public)
            </label>
            <input
              id="supabase-key"
              type="password"
              className="preview-input"
              style={{ width: '100%', padding: '8px 10px' }}
              placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
              value={anonKey}
              disabled={hasEnvConfig}
              onChange={(e) => setAnonKey(e.target.value)}
            />
          </div>

          <div>
            <button
              type="button"
              className="btn"
              onClick={() => setShowSql((s) => !s)}
              style={{ fontSize: '0.8rem' }}
            >
              {showSql ? '▾ Ẩn SQL tạo bảng' : '▸ Xem SQL tạo bảng trên Supabase (bắt buộc chạy 1 lần)'}
            </button>

            {showSql && (
              <div style={{ marginTop: 8 }}>
                <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: '0 0 8px' }}>
                  File này tạo bảng <code>login_users</code>, tài khoản admin mặc định
                  (<code>admin</code> / <code>admin@123</code>) và nối <code>lessons.user_id</code>{' '}
                  về <code>login_users</code>. Chạy 1 lần trong SQL Editor.
                </p>
                <pre
                  style={{
                    background: '#1C2833',
                    color: '#EBF3F3',
                    padding: 12,
                    borderRadius: 8,
                    fontSize: '0.78rem',
                    overflowX: 'auto',
                    overflowY: 'auto',
                    maxHeight: 320,
                    lineHeight: 1.45,
                  }}
                >
                  {SQL_SNIPPET}
                </pre>
                <button
                  type="button"
                  className="btn"
                  style={{ marginTop: 6 }}
                  onClick={() => {
                    navigator.clipboard.writeText(SQL_SNIPPET);
                    setMessage({ type: 'ok', text: 'Đã copy SQL vào clipboard!' });
                  }}
                >
                  📋 Copy SQL
                </button>
              </div>
            )}
          </div>

          {message && (
            <div className={`auth-message ${message.type === 'ok' ? 'info' : 'error'}`}>
              {message.text}
            </div>
          )}

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              gap: 8,
              paddingTop: 10,
              borderTop: '1px solid var(--border)',
            }}
          >
            <div>
              {!hasEnvConfig && (url || anonKey) && (
                <button type="button" className="btn btn-danger" onClick={handleDisconnect}>
                  Ngắt kết nối
                </button>
              )}
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-primary" onClick={handleSave}>
                💾 Lưu cấu hình
              </button>
            </div>
          </div>

          <p style={{ fontSize: '0.76rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
            Sau khi đăng nhập, bài học của bạn được tự động đồng bộ lên Supabase. Khách chỉ xem
            được các bài đã được chia sẻ công khai.
          </p>
        </div>
      </div>
    </div>
  );
};
