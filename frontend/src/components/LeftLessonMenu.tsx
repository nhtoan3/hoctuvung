import React from 'react';
import { AuthUser } from '../types';

export type AppView = 'home' | 'lessons' | 'detail' | 'admin';

interface LeftLessonMenuProps {
  /** Màn hình đang mở, dùng để tô đậm mục menu tương ứng. */
  view: AppView;
  isOpen: boolean;
  user: AuthUser | null;
  ownCount: number;
  sharedCount: number;
  publicCount: number;
  onGoHome: () => void;
  onGoMyLessons: () => void;
  onGoAdmin: () => void;
  onSignIn: () => void;
  onClose: () => void;
}

/**
 * Menu điều hướng chính (sidebar).
 *   - Trang chủ: khám phá bài công khai + bài người khác chia sẻ cho mình.
 *   - Bài học của tôi: màn hình học / quản lý bài học của chính mình.
 */
export const LeftLessonMenu: React.FC<LeftLessonMenuProps> = ({
  view,
  isOpen,
  user,
  ownCount,
  sharedCount,
  publicCount,
  onGoHome,
  onGoMyLessons,
  onGoAdmin,
  onSignIn,
  onClose,
}) => {
  return (
    <aside className={`side-nav ${isOpen ? 'open' : ''}`} aria-label="Menu chính">
      <div className="side-nav-head">
        <div className="side-nav-brand">
          <span className="side-nav-logo" aria-hidden="true">
            文
          </span>
          <div>
            <strong>Tuvung</strong>
            <small>Từ vựng tiếng Trung</small>
          </div>
        </div>
        <button
          type="button"
          className="side-nav-close"
          onClick={onClose}
          aria-label="Đóng menu"
        >
          ✕
        </button>
      </div>

      <nav className="side-nav-items">
        <button
          type="button"
          className={`side-nav-item ${view === 'home' || view === 'detail' ? 'active' : ''}`}
          onClick={onGoHome}
        >
          <span className="side-nav-icon" aria-hidden="true">
            🏠
          </span>
          <span className="side-nav-label">Trang chủ</span>
          <span className="side-nav-count">{publicCount + sharedCount}</span>
        </button>

        <button
          type="button"
          className={`side-nav-item ${view === 'lessons' ? 'active' : ''}`}
          onClick={onGoMyLessons}
        >
          <span className="side-nav-icon" aria-hidden="true">
            📚
          </span>
          <span className="side-nav-label">Bài học của tôi</span>
          <span className="side-nav-count">{ownCount}</span>
        </button>

        {user?.role === 'admin' && (
          <button
            type="button"
            className={`side-nav-item ${view === 'admin' ? 'active' : ''}`}
            onClick={onGoAdmin}
          >
            <span className="side-nav-icon" aria-hidden="true">
              🛡️
            </span>
            <span className="side-nav-label">Quản lý hệ thống</span>
          </button>
        )}
      </nav>

      <div className="side-nav-foot">
        {user ? (
          <div className="side-nav-user">
            <span className="side-nav-user-icon" aria-hidden="true">
              👤
            </span>
            <div>
              <strong>{user.username || 'Tài khoản'}</strong>
              <small>{user.email || 'Đã đăng nhập'}</small>
            </div>
          </div>
        ) : (
          <button type="button" className="btn btn-primary side-nav-signin" onClick={onSignIn}>
            👤 Đăng nhập
          </button>
        )}
      </div>
    </aside>
  );
};
