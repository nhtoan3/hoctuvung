import React, { useEffect, useMemo, useState } from 'react';
import { ShareUser } from '../types';
import { fetchShareUsers } from '../utils/apiClient';
import { AppButton } from '../ui/AppButton';

type ShareMode = 'private' | 'public' | 'users';

function shareErrorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (/could not find the function|does not exist|schema cache/i.test(message)) {
    return 'Chưa cài bảng chia sẻ. Hãy chạy file supabase-lesson-shares.sql trên Supabase.';
  }
  return message;
}

interface ShareModalProps {
  isOpen: boolean;
  lessonName: string;
  initialPublic: boolean;
  initialSharedWith: string[];
  onClose: () => void;
  /** Trả về promise: lỗi sẽ hiện trong modal và modal không đóng. */
  onSave: (isPublic: boolean, sharedWith: string[]) => Promise<void>;
}

/**
 * Chọn cách chia sẻ bài học:
 *   - Riêng tư (không chia sẻ)
 *   - Chia sẻ mọi người (công khai, kể cả khách)
 *   - Chia sẻ theo user
 */
export const ShareModal: React.FC<ShareModalProps> = ({
  isOpen,
  lessonName,
  initialPublic,
  initialSharedWith,
  onClose,
  onSave,
}) => {
  const [mode, setMode] = useState<ShareMode>('private');
  const [selected, setSelected] = useState<string[]>([]);
  const [users, setUsers] = useState<ShareUser[]>([]);
  const [search, setSearch] = useState('');
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // `initialSharedWith` là mảng mới mỗi lần App render, nên so sánh bằng chuỗi.
  const initialKey = initialSharedWith.join('|');

  useEffect(() => {
    if (!isOpen) return;
    setMode(initialPublic ? 'public' : initialSharedWith.length > 0 ? 'users' : 'private');
    setSelected(initialSharedWith);
    setSearch('');
    setError('');
    setBusy(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialPublic, initialKey]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoadingUsers(true);
    setError('');

    fetchShareUsers()
      .then((list) => {
        if (!cancelled) setUsers(list);
      })
      .catch((err) => {
        if (!cancelled) {
          setUsers([]);
          setError(shareErrorMessage(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingUsers(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (user) =>
        user.username.toLowerCase().includes(q) || user.email.toLowerCase().includes(q)
    );
  }, [users, search]);

  if (!isOpen) return null;

  const toggleUser = (id: string) => {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id]
    );
  };

  const handleSave = async () => {
    if (mode === 'users' && selected.length === 0) {
      setError('Chọn ít nhất một tài khoản, hoặc chuyển sang chế độ Riêng tư.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      await onSave(mode === 'public', mode === 'users' ? selected : []);
    } catch (err) {
      setError(shareErrorMessage(err));
      setBusy(false);
    }
  };

  const option = (
    value: ShareMode,
    icon: string,
    title: string,
    description: string
  ) => (
    <label className={`share-option ${mode === value ? 'selected' : ''}`}>
      <input
        type="radio"
        name="share-mode"
        checked={mode === value}
        onChange={() => setMode(value)}
        disabled={busy}
      />
      <span className="share-option-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="share-option-text">
        <strong>{title}</strong>
        <small>{description}</small>
      </span>
    </label>
  );

  return (
    <div
      className="modal-backdrop open"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        className="modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-modal-title"
        style={{ maxWidth: 540 }}
      >
        <div className="modal-header">
          <div>
            <h2
              id="share-modal-title"
              style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}
            >
              🔗 Chia sẻ bài học
            </h2>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>{lessonName}</p>
          </div>
          <button className="modal-close-btn" onClick={onClose} title="Đóng" disabled={busy}>
            ✕
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="share-options">
            {option('private', '🔒', 'Riêng tư', 'Chỉ bạn xem được bài này.')}
            {option('public', '🌐', 'Chia sẻ mọi người (công khai)', 'Ai cũng xem được, kể cả khách chưa đăng nhập.')}
            {option('users', '👥', 'Chia sẻ theo user', 'Chỉ những tài khoản bạn chọn.')}
          </div>

          {mode === 'users' && (
            <div className="share-user-panel">
              <input
                type="text"
                className="preview-input"
                style={{ width: '100%', padding: '9px 11px' }}
                placeholder="Tìm theo tên đăng nhập hoặc email..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                disabled={busy}
              />

              {loadingUsers ? (
                <p className="share-hint">Đang tải danh sách tài khoản...</p>
              ) : filteredUsers.length === 0 ? (
                <p className="share-hint">
                  {users.length === 0
                    ? 'Chưa có tài khoản nào khác để chia sẻ.'
                    : 'Không tìm thấy tài khoản phù hợp.'}
                </p>
              ) : (
                <div className="share-user-list">
                  {filteredUsers.map((user) => (
                    <label key={user.id} className="share-user-row">
                      <input
                        type="checkbox"
                        checked={selected.includes(user.id)}
                        onChange={() => toggleUser(user.id)}
                        disabled={busy}
                      />
                      <span className="share-user-text">
                        <strong>{user.username}</strong>
                        {user.email && <small>{user.email}</small>}
                      </span>
                    </label>
                  ))}
                </div>
              )}

              <p className="share-hint">Đã chọn {selected.length} tài khoản.</p>
            </div>
          )}

          {error && <div className="auth-message error">{error}</div>}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <AppButton type="button" className="btn" onClick={onClose} disabled={busy}>
              Hủy
            </AppButton>
            <AppButton
              type="button"
              className="btn btn-primary"
              style={{ fontWeight: 700 }}
              onClick={handleSave}
              disabled={busy}
            >
              {busy ? '⏳ Đang lưu...' : 'Lưu chia sẻ'}
            </AppButton>
          </div>
        </div>
      </div>
    </div>
  );
};
