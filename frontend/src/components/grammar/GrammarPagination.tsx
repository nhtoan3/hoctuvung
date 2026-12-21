import React from 'react';
import { buildGrammarPageList } from '../../utils/grammarDocText';
import { AppButton } from '../../ui/AppButton';

interface GrammarPaginationProps {
  /** Trang hiện tại, bắt đầu từ 1. */
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  /** Đang ở chế độ phóng to trang (toàn màn hình). */
  zoomed: boolean;
  /** Nút ⛶ Phóng to (ẩn khi đã phóng to hoặc không truyền). */
  onToggleZoom?: () => void;
}

/** Thanh phân trang nội dung Ngữ pháp kiểu Word: dãy nút số trang 1, 2, … n + ‹ ›. */
export const GrammarPagination: React.FC<GrammarPaginationProps> = ({
  page,
  totalPages,
  onPageChange,
  zoomed,
  onToggleZoom,
}) => {
  const total = Math.max(1, totalPages);
  const current = Math.min(Math.max(1, page), total);
  const pages = buildGrammarPageList(current, total);

  return (
    <nav className="grammar-pagination" aria-label="Phân trang nội dung ngữ pháp">
      <span className="grammar-pagination-info">
        Trang {current} / {total}
      </span>
      <div className="grammar-pagination-pages">
        <AppButton
          className="btn grammar-page-nav"
          type="button"
          size="small"
          disabled={current <= 1}
          onClick={() => onPageChange(current - 1)}
          aria-label="Trang trước"
          title="Trang trước"
        >
          ‹
        </AppButton>
        {pages.map((item, idx) =>
          item === 'ellipsis' ? (
            <span
              key={`ellipsis-${idx}`}
              className="grammar-pagination-ellipsis"
              aria-hidden="true"
            >
              …
            </span>
          ) : (
            <AppButton
              key={item}
              className={`btn grammar-page-btn ${item === current ? 'active' : ''}`}
              type="button"
              size="small"
              onClick={() => onPageChange(item)}
              aria-label={`Trang ${item}`}
              aria-current={item === current ? 'page' : undefined}
            >
              {item}
            </AppButton>
          ),
        )}
        <AppButton
          className="btn grammar-page-nav"
          type="button"
          size="small"
          disabled={current >= total}
          onClick={() => onPageChange(current + 1)}
          aria-label="Trang sau"
          title="Trang sau"
        >
          ›
        </AppButton>
      </div>
      {!zoomed && onToggleZoom && (
        <AppButton
          className="btn grammar-zoom-btn"
          type="button"
          size="small"
          onClick={onToggleZoom}
          title="Phóng to trang toàn màn hình"
        >
          ⛶ Phóng to
        </AppButton>
      )}
    </nav>
  );
};
