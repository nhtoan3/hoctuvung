import React from 'react';
import { AppButton } from '../ui/AppButton';
import { AppSelect } from '../ui/AppSelect';

interface TablePaginationProps {
  /** Trang hiện tại, bắt đầu từ 1. */
  page: number;
  pageSize: number;
  /** Tổng số dòng (sau khi lọc). */
  total: number;
  onPageChange: (page: number) => void;
  /** Bỏ trống nếu bảng không cho đổi số dòng mỗi trang. */
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: number[];
  /** Danh từ hiển thị sau tổng số, ví dụ "từ", "bộ thủ", "tài khoản". */
  itemLabel?: string;
  /** Nhãn trước ô chọn số dòng mỗi trang (mặc định "Số dòng:"). */
  pageSizeLabel?: string;
  /** aria-label cho ô chọn số dòng mỗi trang. */
  pageSizeAriaLabel?: string;
}

/** Thanh phân trang dùng chung cho mọi bảng trong hệ thống. */
export const TablePagination: React.FC<TablePaginationProps> = ({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [5, 10, 15, 20, 0],
  itemLabel = 'dòng',
  pageSizeLabel = 'Số dòng:',
  pageSizeAriaLabel = 'Số dòng mỗi trang',
}) => {
  if (total <= 0) return null;

  const showAll = pageSize <= 0;
  const totalPages = showAll ? 1 : Math.max(1, Math.ceil(total / pageSize));
  const currentPage = showAll ? 1 : Math.min(Math.max(1, page), totalPages);
  const start = showAll ? 1 : (currentPage - 1) * pageSize + 1;
  const end = showAll ? total : Math.min(currentPage * pageSize, total);

  return (
    <div className="table-pagination">
      <div className="pagination-info">
        Hiển thị <strong>{start}</strong>–<strong>{end}</strong> / {total} {itemLabel}
      </div>
      <div className="pagination-controls">
        {onPageSizeChange && (
          <label className="pagination-size">
            {pageSizeLabel}
            <AppSelect
              value={String(pageSize)}
              onChange={(value) => onPageSizeChange(Number(value))}
              options={pageSizeOptions.map((size) => ({
                value: String(size),
                label: size <= 0 ? 'Tất cả' : String(size),
              }))}
              aria-label={pageSizeAriaLabel}
              sx={{
                minWidth: 78,
                '& .MuiSelect-select': { padding: '4px 8px', fontSize: '0.82rem' },
              }}
            />
          </label>
        )}
        <AppButton
          type="button"
          className="btn"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={showAll || currentPage <= 1}
        >
          ‹ Trước
        </AppButton>
        <span className="pagination-page">
          Trang {currentPage} / {totalPages}
        </span>
        <AppButton
          type="button"
          className="btn"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={showAll || currentPage >= totalPages}
        >
          Sau ›
        </AppButton>
      </div>
    </div>
  );
};
