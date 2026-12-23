import React from 'react';
import { AuthUser } from '../types';
import { AppButton } from '../ui/AppButton';

export type AppView = 'home' | 'lessons' | 'detail' | 'admin' | 'reading' | 'quiz' | 'vocabAnalysis' | 'search';

interface LeftLessonMenuProps {
  /** Màn hình đang mở, dùng để tô đậm mục menu tương ứng. */
  view: AppView;
  isOpen: boolean;
  /** Thu gọn sidebar thành dải icon (chỉ áp dụng trên desktop). */
  isCollapsed: boolean;
  user: AuthUser | null;
  ownCount: number;
  sharedCount: number;
  publicCount: number;
  onGoHome: () => void;
  onGoMyLessons: () => void;
  onGoQuiz: () => void;
  onGoVocabAnalysis: () => void;
  onGoAdmin: () => void;
  onSignIn: () => void;
  onClose: () => void;
  onToggleCollapse: () => void;
}

/**
 * Menu điều hướng chính (sidebar).
 *   - Trang chủ: khám phá bài công khai + bài người khác chia sẻ cho mình.
 *   - Bài học của tôi: màn hình học / quản lý bài học của chính mình.
 *
 * Trên desktop có thể thu gọn thành dải icon; trên tablet/mobile menu là
 * drawer trượt nên luôn hiển thị đầy đủ nhãn.
 */
export const LeftLessonMenu: React.FC<LeftLessonMenuProps> = ({
  view,
  isOpen,
  isCollapsed,
  user,
  ownCount,
  sharedCount,
  publicCount,
  onGoHome,
  onGoMyLessons,
  onGoQuiz,
  onGoVocabAnalysis,
  onGoAdmin,
  onSignIn,
  onClose,
  onToggleCollapse,
}) => {
  const collapseLabel = isCollapsed ? 'Mở rộng menu' : 'Thu gọn menu';

  return (
    <aside
      className={`side-nav ${isOpen ? 'open' : ''} ${isCollapsed ? 'is-collapsed' : ''}`}
      aria-label="Menu chính"
    >
      <div className="side-nav-head">
        <div className="side-nav-brand">
          <span className="side-nav-logo" aria-hidden="true">
            文
          </span>
          <div className="side-nav-brand-text">
            <strong>Tuvung</strong>
            <small>Từ vựng tiếng Trung</small>
          </div>
        </div>
        <div className="side-nav-head-actions">
          <button
            type="button"
            className="side-nav-collapse"
            onClick={onToggleCollapse}
            aria-label={collapseLabel}
            aria-expanded={!isCollapsed}
            title={collapseLabel}
          >
            {isCollapsed ? '»' : '«'}
          </button>
          <button
            type="button"
            className="side-nav-close"
            onClick={onClose}
            aria-label="Đóng menu"
          >
            ✕
          </button>
        </div>
      </div>

      <nav className="side-nav-items">
        <button
          type="button"
          className={`side-nav-item ${view === 'home' || view === 'detail' ? 'active' : ''}`}
          onClick={onGoHome}
          aria-label="Trang chủ"
          title="Trang chủ"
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
          aria-label="Bài học của tôi"
          title="Bài học của tôi"
        >
          <span className="side-nav-icon" aria-hidden="true">
            📚
          </span>
          <span className="side-nav-label">Bài học của tôi</span>
          <span className="side-nav-count">{ownCount}</span>
        </button>

        <button
          type="button"
          className={`side-nav-item ${view === 'quiz' ? 'active' : ''}`}
          onClick={onGoQuiz}
          aria-label="Quiz tổng hợp"
          title="Quiz tổng hợp"
        >
          <span className="side-nav-icon" aria-hidden="true">
            🎯
          </span>
          <span className="side-nav-label">Quiz tổng hợp</span>
        </button>

        <button
          type="button"
          className={`side-nav-item ${view === 'vocabAnalysis' ? 'active' : ''}`}
          onClick={onGoVocabAnalysis}
          aria-label="Phân tích từ vựng"
          title="Phân tích từ vựng"
        >
          <span className="side-nav-icon" aria-hidden="true">
            🔍
          </span>
          <span className="side-nav-label">Phân tích từ vựng</span>
        </button>

        {user?.role === 'admin' && (
          <button
            type="button"
            className={`side-nav-item ${view === 'admin' ? 'active' : ''}`}
            onClick={onGoAdmin}
            aria-label="Quản lý hệ thống"
            title="Quản lý hệ thống"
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
          <div
            className="side-nav-user"
            title={`${user.username || 'Tài khoản'} — ${user.email || 'Đã đăng nhập'}`}
          >
            <span className="side-nav-user-icon" aria-hidden="true">
              👤
            </span>
            <div className="side-nav-user-text">
              <strong>{user.username || 'Tài khoản'}</strong>
              <small>{user.email || 'Đã đăng nhập'}</small>
            </div>
          </div>
        ) : (
          <AppButton
            type="button"
            className="btn btn-primary side-nav-signin"
            onClick={onSignIn}
            aria-label="Đăng nhập"
            title="Đăng nhập"
          >
            👤 <span className="side-nav-signin-label">Đăng nhập</span>
          </AppButton>
        )}
      </div>
    </aside>
  );
};
