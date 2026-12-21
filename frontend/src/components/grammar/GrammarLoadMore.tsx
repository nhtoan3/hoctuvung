import React from 'react';
import { AppButton } from '../../ui/AppButton';

interface GrammarLoadMoreProps {
  /** Số đoạn đang hiển thị (preview) / đã nạp vào editor. */
  shown: number;
  /** Tổng số đoạn của document. */
  total: number;
  /** Số đoạn mỗi lần tải thêm (15 thường / 20 khi phóng to). */
  chunkSize: number;
  hasMore: boolean;
  onLoadMore: () => void;
  /** Đang ở chế độ phóng to trang (toàn màn hình). */
  zoomed: boolean;
  /** Nút ⛶ Phóng to (ẩn khi đã phóng to hoặc không truyền). */
  onToggleZoom?: () => void;
}

/** Chân khu vực nội dung Ngữ pháp: tiến độ tải, nút Tải thêm dự phòng và nút phóng to trang. */
export const GrammarLoadMore: React.FC<GrammarLoadMoreProps> = ({
  shown,
  total,
  chunkSize,
  hasMore,
  onLoadMore,
  zoomed,
  onToggleZoom,
}) => (
  <div className="grammar-load-more">
    <span className="grammar-load-info">
      Đã hiển thị {shown} / {total} đoạn
    </span>
    <div className="grammar-load-actions">
      {hasMore && (
        <AppButton
          className="btn grammar-load-btn"
          type="button"
          size="small"
          onClick={onLoadMore}
        >
          ⬇ Tải thêm {chunkSize} đoạn
        </AppButton>
      )}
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
    </div>
  </div>
);
