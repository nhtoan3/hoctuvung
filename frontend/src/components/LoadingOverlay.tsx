import React from 'react';
import { ProgressRing } from './ProgressRing';

interface LoadingOverlayProps {
  /** Chỉ hiển thị khi true. */
  show: boolean;
  label?: string;
  /** Phủ trong khung cha (cần cha position: relative) thay vì toàn màn hình. */
  contained?: boolean;
}

/**
 * Lớp phủ chờ với vòng quay tròn, dùng khi nội dung bài học
 * đang được làm mới (ví dụ chọn bài khác ở dropdown).
 */
export const LoadingOverlay: React.FC<LoadingOverlayProps> = ({
  show,
  label = 'Đang tải…',
  contained = false,
}) => {
  if (!show) return null;

  return (
    <div
      className={`loading-overlay ${contained ? 'is-contained' : ''}`.trim()}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="loading-overlay-card">
        <ProgressRing size={34} thickness={3} label={label} />
        <span>{label}</span>
      </div>
    </div>
  );
};
