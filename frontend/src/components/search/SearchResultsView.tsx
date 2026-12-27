import React, { useEffect, useState } from 'react';
import { GlobalSearchResult } from '../../types';
import { searchAll } from '../../utils/apiClient';
import { SearchHitList } from './SearchHitList';
import { isSearchableQuery } from './searchUtils';
import { PageHeader } from '../PageHeader';

const PAGE_LIMIT = 50;

interface SearchResultsViewProps {
  /** Từ khoá lấy từ `/search?q=…`. */
  query: string;
}

/**
 * Trang kết quả đầy đủ khi người dùng nhấn Enter hoặc bấm “Xem tất cả”.
 * F5 / mở link trực tiếp vẫn giữ kết quả nhờ query nằm trong URL.
 */
export const SearchResultsView: React.FC<SearchResultsViewProps> = ({ query }) => {
  const [result, setResult] = useState<GlobalSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const trimmed = query.trim();
  const searchable = isSearchableQuery(trimmed);

  useEffect(() => {
    if (!searchable) {
      setResult(null);
      setError('');
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    searchAll(trimmed, { limit: PAGE_LIMIT })
      .then((data) => {
        if (!active) return;
        setResult(data);
        setError('');
      })
      .catch((err: unknown) => {
        if (!active) return;
        setResult(null);
        setError(err instanceof Error ? err.message : 'Không tìm kiếm được.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [trimmed, searchable]);

  return (
    <div className="search-results-view">
      <PageHeader
        className="search-results-head"
        title="🔍 Kết quả tìm kiếm"
        subtitle={
          trimmed ? (
            <>
              Từ khoá: <strong>“{trimmed}”</strong>
            </>
          ) : (
            'Nhập từ khoá ở ô tìm kiếm trên thanh trên cùng để bắt đầu.'
          )
        }
      />

      {!searchable ? (
        <p className="search-empty">
          Từ khoá cần ít nhất 2 ký tự (hoặc 1 chữ Hán) để tìm kiếm.
        </p>
      ) : loading ? (
        <p className="search-status">Đang tìm…</p>
      ) : error ? (
        <p className="search-error">⚠️ {error}</p>
      ) : (
        <>
          <SearchHitList result={result} query={trimmed} />
          {result?.truncated && (
            <p className="search-status">
              Chỉ hiển thị tối đa {PAGE_LIMIT} kết quả mỗi nhóm. Dùng từ khoá cụ thể hơn để thu hẹp.
            </p>
          )}
        </>
      )}
    </div>
  );
};
