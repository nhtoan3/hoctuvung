import React, { useEffect, useRef } from 'react';
import { AppButton } from '../ui/AppButton';
import { GlobalSearchBar } from './search/GlobalSearchBar';

export interface AppHeaderProps {
  onOpenMenu: () => void;
}

/**
 * Header ngang trên cùng của app shell: nút mở menu (mobile/tablet), logo,
 * tên app và tìm kiếm toàn cục. Header sticky nên chiều cao thực tế được đo
 * lại bằng `ResizeObserver` và ghi vào CSS var `--app-header-h` để sidebar
 * đặt `top` đúng bên dưới header.
 */
export const AppHeader: React.FC<AppHeaderProps> = ({ onOpenMenu }) => {
  const headerRef = useRef<HTMLElement | null>(null);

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
        </div>
      </div>
    </header>
  );
};
