import React from 'react';

interface PageHeaderProps {
  /** Tiêu đề chính (chỉ nên có 1 `h1` mỗi màn hình). */
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  /** Cụm nút/điều khiển đặt bên phải tiêu đề. */
  actions?: React.ReactNode;
  /** Class thêm (giữ class cũ như `home-hero`, `admin-header`, …). */
  className?: string;
  /** Nội dung phụ dưới subtitle (chip, meta, mô tả tương tác…). */
  children?: React.ReactNode;
}

/**
 * Đầu trang dùng chung cho các màn cấp trang: tiêu đề `h1`, subtitle và
 * vùng hành động bên phải; mobile-first tự xếp dọc dưới 576px.
 */
export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  subtitle,
  actions,
  className,
  children,
}) => (
  <header className={`page-header ${className ?? ''}`.trim()}>
    <div className="page-header-main">
      <h1>{title}</h1>
      {subtitle && <p className="subtitle">{subtitle}</p>}
      {children}
    </div>
    {actions && <div className="page-header-actions">{actions}</div>}
  </header>
);
