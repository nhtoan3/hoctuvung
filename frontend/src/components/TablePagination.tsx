import React from 'react';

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
}

/** Thanh phân trang dùng chung cho mọi bảng trong hệ thống. */
export const TablePagination: React.FC<TablePaginationProps> = ({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50, 100],
  itemLabel = 'dòng',
}) => {
  if (total <= 0) return null;

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const start = (currentPage - 1) * pageSize + 1;
  const end = Math.min(currentPage * pageSize, total);

  return (
    <div className="table-pagination">
      <div className="pagination-info">
        Hiển thị <strong>{start}</strong>–<strong>{end}</strong> / {total} {itemLabel}
      </div>
      <div className="pagination-controls">
        {onPageSizeChange && (
          <label className="pagination-size">
            Số dòng:
            <select
              value={pageSize}
              onChange={(event) => onPageSizeChange(Number(event.target.value))}
              aria-label="Số dòng mỗi trang"
            >
              {pageSizeOptions.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          type="button"
          className="btn"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage <= 1}
        >
          ‹ Trước
        </button>
        <span className="pagination-page">
          Trang {currentPage} / {totalPages}
        </span>
        <button
          type="button"
          className="btn"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage >= totalPages}
        >
          Sau ›
        </button>
      </div>
    </div>
  );
};
