import { useEffect, useState } from 'react';

interface UsePaginationOptions {
  /** Số dòng mặc định mỗi trang. */
  initialPageSize?: number;
  /**
   * Khi giá trị này đổi (ví dụ từ khóa tìm kiếm), quay về trang đầu.
   * Không truyền thì giữ nguyên trang khi danh sách thay đổi.
   */
  resetKey?: unknown;
}

/**
 * Phân trang phía client cho các bảng: trả về trang hiện tại, số dòng mỗi trang
 * và danh sách dòng của trang đó.
 */
export function usePagination<T>(items: T[], options: UsePaginationOptions = {}) {
  const { initialPageSize = 10, resetKey } = options;
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);

  // pageSize <= 0 nghĩa là hiển thị tất cả dòng trên một trang.
  const showAll = pageSize <= 0;
  const total = items.length;
  const totalPages = showAll ? 1 : Math.max(1, Math.ceil(total / pageSize));
  const currentPage = showAll ? 1 : Math.min(page, totalPages);
  const pageStart = showAll ? 0 : (currentPage - 1) * pageSize;
  const pageItems = showAll ? items : items.slice(pageStart, pageStart + pageSize);

  // Đổi bộ lọc hoặc số dòng mỗi trang thì quay về trang đầu.
  useEffect(() => {
    setPage(1);
  }, [resetKey, pageSize]);

  // Xóa dòng có thể làm trang hiện tại vượt quá số trang còn lại.
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  return {
    page: currentPage,
    setPage,
    pageSize,
    setPageSize,
    totalPages,
    pageStart,
    pageItems,
  };
}
