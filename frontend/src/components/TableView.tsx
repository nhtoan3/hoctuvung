import React, { useState, useEffect, useRef } from 'react';
import { VocabItem, VocabStatus } from '../types';
import { ProgressRing } from './ProgressRing';
import { RadicalsDisplay } from './RadicalsDisplay';

interface TableViewProps {
  items: VocabItem[];
  speakingId: number | null;
  onPlayAudio: (item: VocabItem) => void;
  onOpenStroke: (item: VocabItem) => void;
  onCycleStatus: (id: number) => void;
  onDeleteWord: (id: number) => void;
  onDeleteWords: (ids: number[]) => void;
  /** Tính lại bộ thủ cho toàn bộ từ trong bài. */
  onRefreshAllRadicals: () => Promise<unknown> | void;
  onOpenImport: () => void;
  /** Khách / bài public của người khác: ẩn mọi thao tác ghi. */
  readOnly?: boolean;
}

const STATUS_LABELS = ['Chưa thuộc', 'Đang ôn', 'Đã thuộc'];

export const TableView: React.FC<TableViewProps> = ({
  items,
  speakingId,
  onPlayAudio,
  onOpenStroke,
  onCycleStatus,
  onDeleteWord,
  onDeleteWords,
  onRefreshAllRadicals,
  onOpenImport,
  readOnly = false,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | '0' | '1' | '2'>('all');
  const [hidePinyin, setHidePinyin] = useState(false);
  const [hideMeaning, setHideMeaning] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [selectedRowIdx, setSelectedRowIdx] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
  const [radicalsBusy, setRadicalsBusy] = useState(false);
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const rowRefs = useRef<Array<HTMLTableRowElement | null>>([]);
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  const handleRefreshAllRadicals = async () => {
    if (radicalsBusy || items.length === 0) return;
    setRadicalsBusy(true);
    const startedAt = performance.now();
    try {
      await onRefreshAllRadicals();
    } finally {
      // Giữ vòng quay tối thiểu để người dùng thấy phản hồi dù tính rất nhanh.
      const remaining = 450 - (performance.now() - startedAt);
      if (remaining > 0) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, remaining));
      }
      setRadicalsBusy(false);
    }
  };

  const filteredItems = items.filter((item) => {
    if (statusFilter !== 'all' && String(item.status) !== statusFilter) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase().trim();
    return (
      item.hanzi.includes(q) ||
      item.pinyin.toLowerCase().includes(q) ||
      item.meaning.toLowerCase().includes(q) ||
      item.radicals.toLowerCase().includes(q)
    );
  });

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * pageSize;
  const pageItems = filteredItems.slice(pageStart, pageStart + pageSize);

  // Đổi bộ lọc / số dòng mỗi trang thì quay về trang đầu.
  useEffect(() => {
    setPage(1);
    setSelectedRowIdx(0);
  }, [searchQuery, statusFilter, pageSize]);

  // Xóa từ có thể làm trang hiện tại vượt quá số trang còn lại.
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  useEffect(() => {
    if (selectedRowIdx >= pageItems.length) {
      setSelectedRowIdx(Math.max(0, pageItems.length - 1));
    }
  }, [pageItems.length, selectedRowIdx]);

  useEffect(() => {
    const valid = new Set(items.map((item) => item.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set([...prev].filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [items]);

  const visibleIds = pageItems.map((item) => item.id);
  const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
  const someSelected = visibleIds.some((id) => selectedIds.has(id));

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected && !allSelected;
    }
  }, [someSelected, allSelected]);

  const toggleRowSelected = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        visibleIds.forEach((id) => next.delete(id));
      } else {
        visibleIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const handleDeleteSelected = () => {
    if (selectedIds.size === 0) return;
    if (!window.confirm(`Xóa ${selectedIds.size} từ đã chọn?`)) return;
    onDeleteWords([...selectedIds]);
    setSelectedIds(new Set());
  };

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (document.querySelector('.modal-backdrop.open')) return;
      if (pageItems.length === 0) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedRowIdx((prev) => {
          const next = Math.min(pageItems.length - 1, prev + 1);
          rowRefs.current[next]?.scrollIntoView({ block: 'nearest' });
          return next;
        });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedRowIdx((prev) => {
          const next = Math.max(0, prev - 1);
          rowRefs.current[next]?.scrollIntoView({ block: 'nearest' });
          return next;
        });
      } else if (e.code === 'Space') {
        e.preventDefault();
        const target = pageItems[selectedRowIdx];
        if (target) onPlayAudio(target);
      } else if (e.key.toLowerCase() === 'w') {
        e.preventDefault();
        const target = pageItems[selectedRowIdx];
        if (target) onOpenStroke(target);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [pageItems, selectedRowIdx, onPlayAudio, onOpenStroke]);

  const toggleReveal = (key: string) => {
    setRevealedIds((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <section>
      <div className="toolbar-card">
        <div className="toolbar-group">
          <input
            type="text"
            className="search-input"
            placeholder="Tìm chữ Hán, pinyin, nghĩa, bộ thủ..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSelectedRowIdx(0);
            }}
          />
          <button
            className={`btn ${statusFilter === 'all' ? 'active' : ''}`}
            onClick={() => {
              setStatusFilter('all');
              setSelectedRowIdx(0);
            }}
          >
            Tất cả ({items.length})
          </button>
          {(['0', '1', '2'] as const).map((st) => (
            <button
              key={st}
              className={`btn ${statusFilter === st ? 'active' : ''}`}
              onClick={() => {
                setStatusFilter(st);
                setSelectedRowIdx(0);
              }}
            >
              {STATUS_LABELS[Number(st) as VocabStatus]}
            </button>
          ))}
        </div>

        <div className="toolbar-group">
          <button
            className={`btn ${hidePinyin ? 'active' : ''}`}
            onClick={() => setHidePinyin((p) => !p)}
          >
            {hidePinyin ? 'Hiện Pinyin' : 'Ẩn Pinyin'}
          </button>
          <button
            className={`btn ${hideMeaning ? 'active' : ''}`}
            onClick={() => setHideMeaning((m) => !m)}
          >
            {hideMeaning ? 'Hiện Nghĩa' : 'Ẩn Nghĩa'}
          </button>
          {!readOnly && (
            <>
              <button
                className="btn btn-with-ring"
                onClick={handleRefreshAllRadicals}
                disabled={items.length === 0}
                aria-busy={radicalsBusy}
                title="Tính lại bộ thủ cho toàn bộ từ trong bài bằng thư viện bộ thủ mới nhất"
              >
                {radicalsBusy ? (
                  <ProgressRing size={14} thickness={2} label="Đang cập nhật bộ thủ" />
                ) : (
                  <span aria-hidden="true">🔄</span>
                )}
                <span>{radicalsBusy ? 'Đang cập nhật…' : 'Cập nhật bộ thủ'}</span>
              </button>
              {selectedIds.size > 0 && (
                <span className="chart-empty">Đã chọn {selectedIds.size} từ</span>
              )}
              <button
                className="btn btn-danger"
                onClick={handleDeleteSelected}
                disabled={selectedIds.size === 0}
              >
                🗑️ Xóa đã chọn
              </button>
              {selectedIds.size > 0 && (
                <button className="btn" onClick={() => setSelectedIds(new Set())}>
                  Bỏ chọn
                </button>
              )}
            </>
          )}
        </div>
      </div>

      <div className="table-wrap">
        <table className="vocab-table">
          <thead>
            <tr>
              {!readOnly && (
                <th className="col-check">
                  <input
                    ref={selectAllRef}
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleSelectAll}
                    title="Chọn tất cả từ đang hiển thị"
                    aria-label="Chọn tất cả từ đang hiển thị"
                  />
                </th>
              )}
              <th className="col-stt">STT</th>
              <th className="col-hanzi">Từ vựng</th>
              <th className="col-audio">Phát âm</th>
              <th className="col-write">Cách viết</th>
              <th className="col-pinyin">Pinyin</th>
              <th className="col-meaning">Nghĩa tiếng Việt</th>
              <th>Bộ thủ sử dụng (50 bộ)</th>
              <th className="col-status">Trạng thái</th>
              {!readOnly && <th style={{ width: 46, textAlign: 'center' }}>Xóa</th>}
            </tr>
          </thead>
          <tbody>
            {filteredItems.length === 0 ? (
              <tr>
                <td colSpan={readOnly ? 8 : 10} style={{ textAlign: 'center', padding: '36px 16px' }}>
                  <p style={{ color: 'var(--text-muted)', marginBottom: 12, fontWeight: 600 }}>
                    {items.length === 0
                      ? 'Bài học này chưa có từ vựng nào.'
                      : 'Không tìm thấy từ vựng phù hợp.'}
                  </p>
                  {items.length === 0 && !readOnly && (
                    <button className="btn btn-primary" onClick={onOpenImport}>
                      ➕ Nhập tay / Import Excel, Word ngay
                    </button>
                  )}
                </td>
              </tr>
            ) : (
              pageItems.map((item, idx) => {
                const isSpeaking = speakingId === item.id;
                const isSelected = idx === selectedRowIdx;
                return (
                  <tr
                    key={item.id}
                    ref={(el) => {
                      rowRefs.current[idx] = el;
                    }}
                    className={`${isSelected ? 'selected-row' : ''} ${isSpeaking ? 'speaking' : ''}`}
                    onClick={() => setSelectedRowIdx(idx)}
                  >
                    {!readOnly && (
                      <td className="col-check">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(item.id)}
                          onChange={() => toggleRowSelected(item.id)}
                          onClick={(e) => e.stopPropagation()}
                          aria-label={`Chọn từ ${item.hanzi}`}
                        />
                      </td>
                    )}
                    <td className="col-stt">{pageStart + idx + 1}</td>
                    <td className="col-hanzi">
                      <button
                        className="hanzi-btn"
                        title="Bấm để nghe phát âm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedRowIdx(idx);
                          onPlayAudio(item);
                        }}
                      >
                        {item.hanzi}
                      </button>
                    </td>
                    <td className="col-audio">
                      <button
                        className={`audio-btn ${isSpeaking ? 'playing' : ''}`}
                        title="Nghe phát âm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedRowIdx(idx);
                          onPlayAudio(item);
                        }}
                      >
                        🔊 Nghe
                      </button>
                    </td>
                    <td className="col-write">
                      <button
                        className="write-btn"
                        title="Xem thứ tự nét viết"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedRowIdx(idx);
                          onOpenStroke(item);
                        }}
                      >
                        ✏️ Viết
                      </button>
                    </td>
                    <td className="col-pinyin">
                      <span
                        className={`${hidePinyin ? 'masked' : ''} ${
                          revealedIds[`p-${item.id}`] ? 'revealed' : ''
                        }`}
                        onClick={(e) => {
                          if (hidePinyin) {
                            e.stopPropagation();
                            toggleReveal(`p-${item.id}`);
                          }
                        }}
                      >
                        {item.pinyin || '—'}
                      </span>
                    </td>
                    <td className="col-meaning">
                      <span
                        className={`${hideMeaning ? 'masked' : ''} ${
                          revealedIds[`m-${item.id}`] ? 'revealed' : ''
                        }`}
                        onClick={(e) => {
                          if (hideMeaning) {
                            e.stopPropagation();
                            toggleReveal(`m-${item.id}`);
                          }
                        }}
                      >
                        {item.meaning}
                      </span>
                    </td>
                    <td className="col-radicals">
                      <RadicalsDisplay radicals={item.radicals} />
                    </td>
                    <td className="col-status">
                      {readOnly ? (
                        <span className={`status-pill status-${item.status}`}>
                          {STATUS_LABELS[item.status]}
                        </span>
                      ) : (
                        <button
                          className={`status-pill status-${item.status}`}
                          title="Bấm để đổi trạng thái"
                          onClick={(e) => {
                            e.stopPropagation();
                            onCycleStatus(item.id);
                          }}
                        >
                          {STATUS_LABELS[item.status]}
                        </button>
                      )}
                    </td>
                    {!readOnly && (
                      <td style={{ textAlign: 'center' }}>
                        <button
                          className="row-delete-btn"
                          title="Xóa từ này"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteWord(item.id);
                          }}
                        >
                          🗑️
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {filteredItems.length > 0 && (
        <div className="table-pagination">
          <div className="pagination-info">
            Hiển thị <strong>{pageStart + 1}</strong>–
            <strong>{Math.min(pageStart + pageSize, filteredItems.length)}</strong> /{' '}
            {filteredItems.length} từ
          </div>
          <div className="pagination-controls">
            <label className="pagination-size">
              Số dòng:
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                aria-label="Số dòng mỗi trang"
              >
                {[5, 10, 15, 20].map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setPage((p) => Math.max(1, p - 1));
                setSelectedRowIdx(0);
              }}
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
              onClick={() => {
                setPage((p) => Math.min(totalPages, p + 1));
                setSelectedRowIdx(0);
              }}
              disabled={currentPage >= totalPages}
            >
              Sau ›
            </button>
          </div>
        </div>
      )}

      <div className="hint-bar">
        <span>
          Mẹo: Bấm <strong>🔊 Nghe</strong> để phát âm • Bấm <strong>✏️ Viết</strong> để xem thứ tự
          nét, điểm đặt bút & tập viết trên ô chữ Điền.
        </span>
        <span>
          Phím tắt: <strong>↑ / ↓</strong> chọn dòng • <strong>Space</strong> nghe •{' '}
          <strong>W</strong> xem cách viết
        </span>
      </div>
    </section>
  );
};
