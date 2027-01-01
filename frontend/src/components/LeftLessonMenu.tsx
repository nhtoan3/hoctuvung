import React from 'react';
import { AuthUser } from '../types';
import { AppButton } from '../ui/AppButton';
import {
  IconBookOpen,
  IconHome,
  IconLogOut,
  IconPlus,
  IconSettings,
  IconShield,
  IconTarget,
  IconUser,
} from '../ui/SidebarIcons';

export type AppView =
  | 'home'
  | 'lessons'
  | 'detail'
  | 'admin'
  | 'reading'
  | 'quiz'
  | 'search'
  | 'settings';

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
  onGoAdmin: () => void;
  onGoSettings: () => void;
  onCreateLesson?: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onClose: () => void;
  onToggleCollapse: () => void;
}

/**
 * Menu điều hướng chính (sidebar).
 *   - Trang chủ: khám phá bài công khai + bài người khác chia sẻ cho mình.
 *   - Bài học của tôi: màn hình học / quản lý bài học của chính mình.
 *   - Đáy sidebar: Cài đặt (giao diện Sáng/Tối), Đăng xuất (khi đăng nhập), rồi hồ sơ tài khoản (username/email) ở dưới cùng; khách thấy Đăng nhập.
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
  onGoAdmin,
  onGoSettings,
  onCreateLesson,
  onSignIn,
  onSignOut,
  onClose,
  onToggleCollapse,
}) => {
  const collapseLabel = isCollapsed ? 'Mở rộng menu' : 'Thu gọn menu';

  return (
    <aside
      className={`side-nav ${isOpen ? 'open' : ''} ${isCollapsed ? 'is-collapsed' : ''}`}
      aria-label="Menu chính"
    >
      <div className="side-nav-top">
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

        {user && onCreateLesson && (
          <AppButton
            type="button"
            className="btn btn-primary side-nav-cta"
            onClick={onCreateLesson}
            aria-label="Tạo bài học"
            title="Tạo bài học"
          >
            <IconPlus className="side-nav-svg" />
            <span className="side-nav-cta-label">Tạo bài học</span>
          </AppButton>
        )}

        <nav className="side-nav-items">
          <div className="side-nav-group">
            <div className="side-nav-group-label">Khám phá</div>
            <button
              type="button"
              className={`side-nav-item ${view === 'home' || view === 'detail' ? 'active' : ''}`}
              onClick={onGoHome}
              aria-label="Trang chủ"
              title="Trang chủ"
            >
              <span className="side-nav-icon" aria-hidden="true">
                <IconHome className="side-nav-svg" />
              </span>
              <span className="side-nav-label">Trang chủ</span>
              <span className="side-nav-count">{publicCount + sharedCount}</span>
            </button>
          </div>

          <div className="side-nav-group">
            <div className="side-nav-group-label">Học tập</div>
            <button
              type="button"
              className={`side-nav-item ${view === 'lessons' ? 'active' : ''}`}
              onClick={onGoMyLessons}
              aria-label="Bài học của tôi"
              title="Bài học của tôi"
            >
              <span className="side-nav-icon" aria-hidden="true">
                <IconBookOpen className="side-nav-svg" />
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
                <IconTarget className="side-nav-svg" />
              </span>
              <span className="side-nav-label">Quiz tổng hợp</span>
            </button>
          </div>

          {user?.role === 'admin' && (
            <div className="side-nav-group">
              <div className="side-nav-group-label">Quản trị</div>
              <button
                type="button"
                className={`side-nav-item ${view === 'admin' ? 'active' : ''}`}
                onClick={onGoAdmin}
                aria-label="Quản lý hệ thống"
                title="Quản lý hệ thống"
              >
                <span className="side-nav-icon" aria-hidden="true">
                  <IconShield className="side-nav-svg" />
                </span>
                <span className="side-nav-label">Quản lý hệ thống</span>
              </button>
            </div>
          )}
        </nav>
      </div>

      <div className="side-nav-bottom">
        <button
          type="button"
          className={`side-nav-item ${view === 'settings' ? 'active' : ''}`}
          onClick={onGoSettings}
          aria-label="Cài đặt"
          title="Cài đặt"
        >
          <span className="side-nav-icon" aria-hidden="true">
            <IconSettings className="side-nav-svg" />
          </span>
          <span className="side-nav-label">Cài đặt</span>
        </button>

        {user && (
          <button
            type="button"
            className="side-nav-item side-nav-logout"
            onClick={onSignOut}
            aria-label="Đăng xuất"
            title="Đăng xuất"
          >
            <span className="side-nav-icon" aria-hidden="true">
              <IconLogOut className="side-nav-svg" />
            </span>
            <span className="side-nav-label">Đăng xuất</span>
          </button>
        )}

        {user ? (
          <div
            className="side-nav-user"
            title={`${user.username || 'Tài khoản'} — ${user.email || 'Đã đăng nhập'}`}
          >
            <span className="side-nav-user-icon" aria-hidden="true">
              <IconUser className="side-nav-svg" />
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
            <IconUser className="side-nav-svg" />
            <span className="side-nav-signin-label">Đăng nhập</span>
          </AppButton>
        )}
      </div>
    </aside>
  );
};
