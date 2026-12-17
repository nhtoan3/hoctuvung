import React, { useEffect, useRef, useState } from 'react';
import Popover from '@mui/material/Popover';
import { AuthUser } from '../types';
import { AppButton } from '../ui/AppButton';
import { GlobalSearchBar } from './search/GlobalSearchBar';
import { useThemeMode } from './ThemeModeProvider';

export interface AppHeaderProps {
  user: AuthUser | null;
  configured: boolean;
  isAdmin: boolean;
  onOpenMenu: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
}

/**
 * Header ngang trên cùng của app shell: logo, tên app, tìm kiếm toàn cục và
 * tài khoản. Header sticky nên chiều cao thực tế được đo lại bằng
 * `ResizeObserver` và ghi vào CSS var `--app-header-h` để sidebar đặt `top`
 * đúng bên dưới header (kể cả khi brand bar wrap trên mobile).
 */
export const AppHeader: React.FC<AppHeaderProps> = ({
  user,
  configured,
  isAdmin,
  onOpenMenu,
  onSignIn,
  onSignOut,
}) => {
  const headerRef = useRef<HTMLElement | null>(null);
  const { mode, toggleMode } = useThemeMode();
  const [accountAnchor, setAccountAnchor] = useState<HTMLElement | null>(null);
  const accountOpen = Boolean(accountAnchor);
  const isUserAdmin = isAdmin || user?.role === 'admin';
  const roleLabel = isUserAdmin ? 'Admin' : 'Người dùng';

  useEffect(() => {
    const element = headerRef.current;
    if (!element) return;

    const applyHeight = () => {
      document.documentElement.style.setProperty('--app-header-h', `${element.offsetHeight}px`);
    };

    applyHeight();
    const observer = new ResizeObserver(applyHeight);
    observer.observe(element);

    return () => {
      observer.disconnect();
    };
  }, []);

  return (
    <header className="app-header" ref={headerRef}>
      <div className="app-header-inner">
        <div className="brand-bar">
          <AppButton
            type="button"
            className="btn nav-toggle"
            onClick={onOpenMenu}
            aria-label="Mở menu"
          >
            ☰
          </AppButton>
          <div className="brand-logo" aria-hidden="true">
            <svg viewBox="0 0 64 64" width="40" height="40">
              <rect width="64" height="64" rx="14" fill="#316A70" />
              <rect
                x="4"
                y="4"
                width="56"
                height="56"
                rx="10"
                fill="none"
                stroke="rgba(255,255,255,0.25)"
                strokeWidth="1.5"
              />
              <line
                x1="32"
                y1="6"
                x2="32"
                y2="58"
                stroke="rgba(255,255,255,0.22)"
                strokeWidth="1.5"
                strokeDasharray="3 3"
              />
              <line
                x1="6"
                y1="32"
                x2="58"
                y2="32"
                stroke="rgba(255,255,255,0.22)"
                strokeWidth="1.5"
                strokeDasharray="3 3"
              />
              <text
                x="32"
                y="44"
                textAnchor="middle"
                fontSize="34"
                fontWeight="700"
                fill="#FFFFFF"
                fontFamily="PingFang SC, Microsoft YaHei, sans-serif"
              >
                文
              </text>
            </svg>
          </div>
          <div className="brand-text">
            <div className="brand-title">Từ vựng tiếng Trung</div>
            <div className="brand-sub">Học theo bài • Bút thuận • Flashcard • Trắc nghiệm</div>
          </div>

          {/* Tìm kiếm toàn cục: ô trên header (desktop) / nút 🔍 (mobile) */}
          <GlobalSearchBar />

          {/* Tài khoản: đăng nhập / hồ sơ / đăng xuất */}
          <div className="brand-account">
            <AppButton
              type="button"
              className="btn theme-toggle-btn"
              onClick={toggleMode}
              aria-label={mode === 'dark' ? 'Chuyển sang chế độ sáng' : 'Chuyển sang chế độ tối'}
              aria-pressed={mode === 'dark'}
              title={mode === 'dark' ? 'Chuyển sang chế độ sáng' : 'Chuyển sang chế độ tối'}
            >
              {mode === 'dark' ? '☀️' : '🌙'}
            </AppButton>
            {configured &&
              (user ? (
                <>
                  <AppButton
                    type="button"
                    variant="text"
                    color="inherit"
                    className="account-trigger"
                    onClick={(event) => setAccountAnchor(event.currentTarget)}
                    aria-haspopup="dialog"
                    aria-expanded={accountOpen}
                    aria-controls={accountOpen ? 'account-popover' : undefined}
                    title="Thông tin tài khoản"
                  >
                    <span className="account-trigger-icon" aria-hidden="true">
                      👤
                    </span>
                    <span className="account-trigger-name">
                      {user.username || 'Tài khoản'}
                    </span>
                  </AppButton>
                  <Popover
                    id="account-popover"
                    open={accountOpen}
                    anchorEl={accountAnchor}
                    onClose={() => setAccountAnchor(null)}
                    anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                    transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                    slotProps={{ paper: { className: 'account-popover' } }}
                  >
                    <div className="account-popover-body" role="dialog" aria-label="Thông tin tài khoản">
                      <div className="account-popover-row">
                        <span className="account-popover-label">Email</span>
                        <span className="account-popover-value">
                          {user.email || 'Chưa có email'}
                        </span>
                      </div>
                      <div className="account-popover-row">
                        <span className="account-popover-label">Vai trò</span>
                        <span
                          className={`role-badge account-role-badge ${
                            isUserAdmin ? 'admin' : 'user'
                          }`}
                        >
                          {roleLabel}
                        </span>
                      </div>
                      <AppButton
                        type="button"
                        className="btn account-logout-btn"
                        variant="outlined"
                        color="inherit"
                        onClick={() => {
                          setAccountAnchor(null);
                          onSignOut();
                        }}
                      >
                        Đăng xuất
                      </AppButton>
                    </div>
                  </Popover>
                </>
              ) : (
                <AppButton className="btn btn-primary" onClick={onSignIn}>
                  👤 Đăng nhập
                </AppButton>
              ))}
          </div>
        </div>
      </div>
    </header>
  );
};
