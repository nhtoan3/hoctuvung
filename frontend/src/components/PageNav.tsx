import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AppButton } from '../ui/AppButton';

export interface BreadcrumbItem {
  label: string;
  /** Bỏ trống ở mục cuối (trang hiện tại). */
  to?: string;
}

interface PageNavProps {
  items: BreadcrumbItem[];
  /** Đường dẫn cho nút quay lại; bỏ trống nếu không cần nút. */
  backTo?: string;
  backLabel?: string;
}

/**
 * Thanh điều hướng chung ở đầu vùng nội dung: nút quay lại + breadcrumb.
 * Giữ một chỗ duy nhất để mọi màn hình có cùng vị trí điều hướng.
 */
export const PageNav: React.FC<PageNavProps> = ({ items, backTo, backLabel }) => {
  const navigate = useNavigate();
  if (items.length === 0) return null;

  return (
    <nav className="page-nav" aria-label="Đường dẫn">
      {backTo && (
        <AppButton
          type="button"
          className="btn page-nav-back"
          onClick={() => navigate(backTo)}
          aria-label={backLabel || 'Quay lại'}
          title={backLabel || 'Quay lại'}
        >
          <span aria-hidden="true">←</span>
        </AppButton>
      )}
      <ol className="page-breadcrumb">
        {items.map((item, index) => {
          const isLast = index === items.length - 1;
          return (
            <li key={`${index}-${item.label}`}>
              {item.to && !isLast ? (
                <Link to={item.to} title={item.label}>
                  {item.label}
                </Link>
              ) : (
                <span aria-current={isLast ? 'page' : undefined} title={item.label}>
                  {item.label}
                </span>
              )}
              {!isLast && (
                <span className="page-breadcrumb-sep" aria-hidden="true">
                  /
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
};
