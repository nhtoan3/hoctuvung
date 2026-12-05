import React from 'react';

interface ProgressRingProps {
  /** 0–100 để hiển thị vòng tiến trình; bỏ trống để quay vô định. */
  value?: number | null;
  size?: number;
  thickness?: number;
  /** Nhãn cho trình đọc màn hình. */
  label?: string;
  className?: string;
}

/**
 * Vòng tiến trình tròn dùng chung cho việc chuyển bài và cập nhật bộ thủ.
 * Có `value` thì vẽ cung theo %; không có `value` thì quay vô định.
 */
export const ProgressRing: React.FC<ProgressRingProps> = ({
  value = null,
  size = 16,
  thickness = 2,
  label = 'Đang tải',
  className = '',
}) => {
  const determinate = typeof value === 'number' && Number.isFinite(value);
  const percent = determinate ? Math.min(100, Math.max(0, value)) : 0;
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  const arc = determinate ? (circumference * percent) / 100 : circumference * 0.28;

  return (
    <span
      className={`progress-ring ${determinate ? '' : 'is-spinning'} ${className}`.trim()}
      style={{ width: size, height: size }}
      role="progressbar"
      aria-label={label}
      aria-valuemin={determinate ? 0 : undefined}
      aria-valuemax={determinate ? 100 : undefined}
      aria-valuenow={determinate ? Math.round(percent) : undefined}
    >
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden="true">
        <circle
          className="progress-ring-track"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={thickness}
        />
        <circle
          className="progress-ring-arc"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={thickness}
          strokeLinecap="round"
          strokeDasharray={`${arc} ${circumference - arc}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
    </span>
  );
};
