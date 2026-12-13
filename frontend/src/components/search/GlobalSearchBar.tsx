import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { appPaths } from '../../routing';
import { GlobalSearchResult } from '../../types';
import { searchAll } from '../../utils/apiClient';
import { AppButton } from '../../ui/AppButton';
import { AppDialog } from '../../ui/AppDialog';
import { AppTextField } from '../../ui/AppTextField';
import { SearchHitList } from './SearchHitList';
import { isSearchableQuery } from './searchUtils';

const DEBOUNCE_MS = 350;
const OVERLAY_LIMIT = 10;

/**
 * Ô tìm kiếm toàn cục đặt trên brand bar.
 *
 * Desktop: ô nhập + panel kết quả tuyệt đối bên dưới.
 * Mobile (<576px, ẩn bằng CSS): nút 🔍 mở hộp thoại chứa ô nhập + kết quả.
 * Enter / “Xem tất cả” chuyển sang `/search?q=…` để F5 và chia sẻ link vẫn giữ kết quả.
 */
export const GlobalSearchBar: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<GlobalSearchResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [panelOpen, setPanelOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const seqRef = useRef(0);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  const trimmed = query.trim();
  const searchable = isSearchableQuery(trimmed);

  // Debounce + bỏ qua kết quả của request cũ (request id tăng dần).
  useEffect(() => {
    if (!searchable) {
      seqRef.current += 1;
      setResult(null);
      setError('');
      setLoading(false);
      return;
    }

    const seq = ++seqRef.current;
    setLoading(true);
    const timer = window.setTimeout(() => {
      searchAll(trimmed, { limit: OVERLAY_LIMIT })
        .then((data) => {
          if (seq !== seqRef.current) return;
          setResult(data);
          setError('');
        })
        .catch((err: unknown) => {
          if (seq !== seqRef.current) return;
          setResult(null);
          setError(err instanceof Error ? err.message : 'Không tìm kiếm được.');
        })
        .finally(() => {
          if (seq === seqRef.current) setLoading(false);
        });
    }, DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [trimmed, searchable]);

  // Đổi route thì đóng mọi lớp kết quả.
  useEffect(() => {
    setPanelOpen(false);
    setMobileOpen(false);
  }, [location.pathname, location.search]);

  // Bấm ra ngoài ô search (desktop) thì đóng panel.
  useEffect(() => {
    if (!panelOpen) return;
    const handler = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setPanelOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [panelOpen]);

  const submit = () => {
    if (!isSearchableQuery(query)) return;
    setPanelOpen(false);
    setMobileOpen(false);
    navigate(appPaths.search(query.trim()));
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      submit();
    } else if (event.key === 'Escape') {
      setPanelOpen(false);
    }
  };

  const handleChange = (value: string) => {
    setQuery(value);
    setPanelOpen(true);
  };

  const closeAll = () => {
    setPanelOpen(false);
    setMobileOpen(false);
  };

  const renderResults = () => (
    <>
      {loading && <p className="search-status">Đang tìm…</p>}
      {error && <p className="search-error">⚠️ {error}</p>}
      {!loading && !error && (
        <SearchHitList result={result} query={trimmed} onNavigate={closeAll} />
      )}
    </>
  );

  return (
    <>
      <div className="global-search" ref={wrapRef}>
        <AppTextField
          className="global-search-input"
          value={query}
          placeholder="🔍 Tìm bài học, từ vựng, đoạn văn…"
          onChange={(event) => handleChange(event.target.value)}
          onFocus={() => {
            if (searchable) setPanelOpen(true);
          }}
          onKeyDown={handleKeyDown}
          slotProps={{ htmlInput: { 'aria-label': 'Tìm kiếm toàn hệ thống', maxLength: 100 } }}
        />
        {panelOpen && searchable && (
          <div className="global-search-panel">
            {renderResults()}
            <div className="global-search-footer">
              <AppButton className="btn" type="button" onClick={submit}>
                Xem tất cả kết quả →
              </AppButton>
            </div>
          </div>
        )}
      </div>

      <AppButton
        className="btn global-search-toggle"
        type="button"
        onClick={() => setMobileOpen(true)}
        aria-label="Tìm kiếm toàn hệ thống"
        title="Tìm kiếm"
      >
        🔍
      </AppButton>

      <AppDialog
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        width={560}
        labelledBy="global-search-mobile-title"
      >
        <div className="modal-header">
          <h3 id="global-search-mobile-title">🔍 Tìm kiếm</h3>
          <AppButton
            className="btn"
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Đóng tìm kiếm"
          >
            ✕
          </AppButton>
        </div>
        <div className="modal-body global-search-mobile-body">
          <AppTextField
            autoFocus
            fullWidth
            value={query}
            placeholder="Tìm bài học, từ vựng, đoạn văn…"
            onChange={(event) => handleChange(event.target.value)}
            onKeyDown={handleKeyDown}
            slotProps={{ htmlInput: { 'aria-label': 'Tìm kiếm toàn hệ thống', maxLength: 100 } }}
          />
          <div className="global-search-mobile-results">{renderResults()}</div>
        </div>
        <div className="modal-footer">
          <AppButton className="btn" type="button" onClick={submit} disabled={!searchable}>
            Xem tất cả kết quả →
          </AppButton>
        </div>
      </AppDialog>
    </>
  );
};
