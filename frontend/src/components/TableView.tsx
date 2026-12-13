import React, { useState, useEffect, useRef } from 'react';
import { VocabItem, VocabStatus } from '../types';
import { ProgressRing } from './ProgressRing';
import { RadicalsDisplay } from './RadicalsDisplay';
import { TablePagination } from './TablePagination';
import { AppButton } from '../ui/AppButton';
import { AppTextField } from '../ui/AppTextField';
import { Alert, Table, TableBody, TableCell, TableHead, TableRow } from '@mui/material';

/** Kết quả một lượt "Cập nhật bộ thủ": AI áp cho bao nhiêu từ, bao nhiêu từ fallback local. */
export interface RadicalRefreshSummary {
  /** Số từ được ghi đè ít nhất một trường (pinyin/bộ thủ) bằng kết quả AI. */
  aiApplied: number;
  /** Số từ phải tính lại bộ thủ bằng `detectRadicals()` local. */
  localFallback: number;
  /** Số batch AI lỗi (mỗi batch tối đa 100 từ). */
  failedBatches: number;
  /** Model AI thực tế đã dùng (rỗng nếu chưa batch nào thành công). */
  model: string;
  /** Thông báo lỗi AI đầu tiên, nếu có. */
  firstError?: string;
}

interface TableViewProps {
  items: VocabItem[];
  speakingId: number | null;
  onPlayAudio: (item: VocabItem) => void;
  onOpenStroke: (item: VocabItem) => void;
  onCycleStatus: (id: number) => void;
  onDeleteWord: (id: number) => void;
  onDeleteWords: (ids: number[]) => void;
  /**
   * Phân tích lại pinyin + bộ thủ cho toàn bộ từ trong bài bằng AI là chính
   * (fallback tính local `detectRadicals()` khi AI lỗi). Nhận callback tiến độ
   * `(done, total)` để hiện trên nút, trả summary để hiện Alert kết quả.
   */
  onRefreshAllRadicals: (
    onProgress?: (done: number, total: number) => void
  ) => Promise<RadicalRefreshSummary> | void;
  onOpenImport: () => void;
  /** Xuất toàn bộ từ của bài ra Excel / TXT. */
  onExportExcel: () => void;
  onExportTxt: () => void;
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
  onExportExcel,
  onExportTxt,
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
  const [radicalsProgress, setRadicalsProgress] = useState('');
  const [radicalsNotice, setRadicalsNotice] = useState<{
    severity: 'success' | 'warning' | 'info';
    text: string;
  } | null>(null);
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const rowRefs = useRef<Array<HTMLTableRowElement | null>>([]);
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  const handleRefreshAllRadicals = async () => {
    if (radicalsBusy || items.length === 0) return;
    setRadicalsBusy(true);
    setRadicalsNotice(null);
    setRadicalsProgress('');
    const startedAt = performance.now();
    try {
      const summary = await onRefreshAllRadicals((done, total) => {
        if (total > 0) setRadicalsProgress(`${done}/${total}`);
      });
      if (summary) {
        const reason = summary.firstError
          ? ` (${summary.firstError.length > 160 ? `${summary.firstError.slice(0, 160)}…` : summary.firstError})`
          : '';
        const modelLabel = summary.model ? ` (${summary.model})` : '';
        if (
          summary.aiApplied > 0 &&
          summary.failedBatches === 0 &&
          summary.localFallback === 0
        ) {
          setRadicalsNotice({
            severity: 'success',
            text: `🤖 Đã phân tích bằng AI${modelLabel} cho ${summary.aiApplied} từ.`,
          });
        } else if (summary.aiApplied > 0) {
          setRadicalsNotice({
            severity: 'warning',
            text: `🤖 Đã phân tích bằng AI${modelLabel} cho ${summary.aiApplied} từ; ${summary.localFallback} từ dùng cách tính sẵn trong máy${reason}.`,
          });
        } else if (summary.localFallback > 0) {
          setRadicalsNotice({
            severity: 'warning',
            text: `Chưa dùng được AI${reason} — bộ thủ đã cập nhật bằng cách tính sẵn trong máy cho ${summary.localFallback} từ.`,
          });
        } else {
          setRadicalsNotice({ severity: 'info', text: 'Chưa có từ nào để phân tích.' });
        }
      }
    } finally {
      // Giữ vòng quay tối thiểu để người dùng thấy phản hồi dù tính rất nhanh.
      const remaining = 450 - (performance.now() - startedAt);
      if (remaining > 0) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, remaining));
      }
      setRadicalsBusy(false);
      setRadicalsProgress('');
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

  const showAllRows = pageSize <= 0;
  const totalPages = showAllRows
    ? 1
    : Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const currentPage = showAllRows ? 1 : Math.min(page, totalPages);
  const pageStart = showAllRows ? 0 : (currentPage - 1) * pageSize;
  const pageItems = showAllRows
    ? filteredItems
    : filteredItems.slice(pageStart, pageStart + pageSize);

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
          <AppTextField
            type="text"
            sx={{ minWidth: 240 }}
            placeholder="Tìm chữ Hán, pinyin, nghĩa, bộ thủ..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSelectedRowIdx(0);
            }}
          />
          <AppButton
            className={`btn ${statusFilter === 'all' ? 'active' : ''}`}
            onClick={() => {
              setStatusFilter('all');
              setSelectedRowIdx(0);
            }}
          >
            Tất cả ({items.length})
          </AppButton>
          {(['0', '1', '2'] as const).map((st) => (
            <AppButton
              key={st}
              className={`btn ${statusFilter === st ? 'active' : ''}`}
              onClick={() => {
                setStatusFilter(st);
                setSelectedRowIdx(0);
              }}
            >
              {STATUS_LABELS[Number(st) as VocabStatus]}
            </AppButton>
          ))}
        </div>

        <div className="toolbar-group">
          <AppButton
            className={`btn ${hidePinyin ? 'active' : ''}`}
            onClick={() => setHidePinyin((p) => !p)}
          >
            {hidePinyin ? 'Hiện Pinyin' : 'Ẩn Pinyin'}
          </AppButton>
          <AppButton
            className={`btn ${hideMeaning ? 'active' : ''}`}
            onClick={() => setHideMeaning((m) => !m)}
          >
            {hideMeaning ? 'Hiện Nghĩa' : 'Ẩn Nghĩa'}
          </AppButton>
          <AppButton
            className="btn"
            onClick={onExportExcel}
            disabled={items.length === 0}
            title="Xuất Excel"
          >
            ⬇️ Excel
          </AppButton>
          <AppButton
            className="btn"
            onClick={onExportTxt}
            disabled={items.length === 0}
            title="Xuất TXT"
          >
            ⬇️ TXT
          </AppButton>
          {!readOnly && (
            <>
              <AppButton
                className="btn btn-with-ring"
                onClick={handleRefreshAllRadicals}
                disabled={items.length === 0}
                aria-busy={radicalsBusy}
                title="Cập nhật bộ thủ bằng AI"
              >
                {radicalsBusy ? (
                  <ProgressRing size={14} thickness={2} label="Đang cập nhật bộ thủ" />
                ) : (
                  <span aria-hidden="true">🔄</span>
                )}
                <span>{radicalsBusy ? `Đang cập nhật…${radicalsProgress ? ` ${radicalsProgress}` : ''}` : 'Bộ thủ'}</span>
              </AppButton>
              {selectedIds.size > 0 && (
                <span className="chart-empty">Đã chọn {selectedIds.size} từ</span>
              )}
              <AppButton
                className="btn btn-danger"
                onClick={handleDeleteSelected}
                disabled={selectedIds.size === 0}
              >
                🗑️ Xóa chọn
              </AppButton>
              {selectedIds.size > 0 && (
                <AppButton className="btn" onClick={() => setSelectedIds(new Set())}>
                  Bỏ chọn
                </AppButton>
              )}
            </>
          )}
        </div>
      </div>

      {radicalsNotice && (
        <Alert
          severity={radicalsNotice.severity}
          sx={{ marginTop: 12 }}
          onClose={() => setRadicalsNotice(null)}
        >
          {radicalsNotice.text}
        </Alert>
      )}

      <div className="table-wrap">
        <Table className="vocab-table">
          <TableHead>
            <TableRow>
              {!readOnly && (
                <TableCell component="th" className="col-check">
                  <input
                    ref={selectAllRef}
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleSelectAll}
                    title="Chọn tất cả"
                    aria-label="Chọn tất cả"
                  />
                </TableCell>
              )}
              <TableCell component="th" className="col-stt">STT</TableCell>
              <TableCell component="th" className="col-hanzi">Từ vựng</TableCell>
              <TableCell component="th" className="col-audio">Phát âm</TableCell>
              <TableCell component="th" className="col-write">Cách viết</TableCell>
              <TableCell component="th" className="col-pinyin">Pinyin</TableCell>
              <TableCell component="th" className="col-meaning">Nghĩa tiếng Việt</TableCell>
              <TableCell component="th">Bộ thủ sử dụng (50 bộ)</TableCell>
              <TableCell component="th" className="col-status">Trạng thái</TableCell>
              {!readOnly && <TableCell component="th" style={{ width: 46, textAlign: 'center' }}>Xóa</TableCell>}
            </TableRow>
          </TableHead>
          <TableBody>
            {filteredItems.length === 0 ? (
              <TableRow>
                <TableCell colSpan={readOnly ? 8 : 10} style={{ textAlign: 'center', padding: '36px 16px' }}>
                  <p style={{ color: 'var(--text-muted)', marginBottom: 12, fontWeight: 600 }}>
                    {items.length === 0
                      ? 'Bài học này chưa có từ vựng nào.'
                      : 'Không tìm thấy từ vựng phù hợp.'}
                  </p>
                  {items.length === 0 && !readOnly && (
                    <AppButton className="btn btn-primary" onClick={onOpenImport}>
                      ➕ Thêm từ
                    </AppButton>
                  )}
                </TableCell>
              </TableRow>
            ) : (
              pageItems.map((item, idx) => {
                const isSpeaking = speakingId === item.id;
                const isSelected = idx === selectedRowIdx;
                return (
                  <TableRow
                    key={item.id}
                    ref={(el) => {
                      rowRefs.current[idx] = el;
                    }}
                    className={`${isSelected ? 'selected-row' : ''} ${isSpeaking ? 'speaking' : ''}`}
                    onClick={() => setSelectedRowIdx(idx)}
                  >
                    {!readOnly && (
                      <TableCell className="col-check">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(item.id)}
                          onChange={() => toggleRowSelected(item.id)}
                          onClick={(e) => e.stopPropagation()}
                          aria-label={`Chọn từ ${item.hanzi}`}
                        />
                      </TableCell>
                    )}
                    <TableCell className="col-stt">{pageStart + idx + 1}</TableCell>
                    <TableCell className="col-hanzi">
                      <button
                        className="hanzi-btn"
                        title="Nghe phát âm"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedRowIdx(idx);
                          onPlayAudio(item);
                        }}
                      >
                        {item.hanzi}
                      </button>
                    </TableCell>
                    <TableCell className="col-audio">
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
                    </TableCell>
                    <TableCell className="col-write">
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
                    </TableCell>
                    <TableCell className="col-pinyin">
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
                    </TableCell>
                    <TableCell className="col-meaning">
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
                    </TableCell>
                    <TableCell className="col-radicals">
                      <RadicalsDisplay radicals={item.radicals} />
                    </TableCell>
                    <TableCell className="col-status">
                      {readOnly ? (
                        <span className={`status-pill status-${item.status}`}>
                          {STATUS_LABELS[item.status]}
                        </span>
                      ) : (
                        <button
                          className={`status-pill status-${item.status}`}
                          title="Đổi trạng thái"
                          onClick={(e) => {
                            e.stopPropagation();
                            onCycleStatus(item.id);
                          }}
                        >
                          {STATUS_LABELS[item.status]}
                        </button>
                      )}
                    </TableCell>
                    {!readOnly && (
                      <TableCell style={{ textAlign: 'center' }}>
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
                      </TableCell>
                    )}
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {filteredItems.length > 0 && (
        <TablePagination
          page={currentPage}
          pageSize={pageSize}
          total={filteredItems.length}
          onPageChange={(next) => {
            setPage(next);
            setSelectedRowIdx(0);
          }}
          onPageSizeChange={setPageSize}
          pageSizeOptions={[5, 10, 15, 20, 0]}
          itemLabel="từ"
        />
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
