import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert } from '@mui/material';
import { AppButton } from '../../ui/AppButton';
import { AppSelect } from '../../ui/AppSelect';
import { ProgressRing } from '../ProgressRing';
import { ReadingPassage, VocabItem } from '../../types';
import { generatePinyin } from '../../utils/chineseHelpers';
import {
  deleteReadingPassage,
  fetchReadingPassages,
  generateReadingPassage,
} from '../../utils/apiClient';

interface ReadingViewProps {
  items: VocabItem[];
  ownerId: string;
  lessonId: string;
  /** Chỉ người đã đăng nhập mới được gọi AI. */
  canGenerate: boolean;
  onPlayAudio: (text: string) => void;
  onRequestLogin: () => void;
}

/** Ngưỡng chọn từ, khớp với backend/src/reading.ts. */
const MIN_WORDS = 3;
const MAX_WORDS = 80;

const STATUS_OPTIONS = [
  { value: 'all', label: 'Tất cả trạng thái' },
  { value: '0', label: 'Chưa thuộc' },
  { value: '1', label: 'Đang ôn' },
  { value: '2', label: 'Đã thuộc' },
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Tô đậm các từ vựng nguồn xuất hiện trong câu (ưu tiên từ dài). */
function highlightWords(text: string, words: string[]): React.ReactNode {
  const terms = [...new Set(words.filter(Boolean))].sort((a, b) => b.length - a.length);
  if (terms.length === 0) return text;
  const regex = new RegExp(`(${terms.map(escapeRegExp).join('|')})`, 'g');
  return text.split(regex).map((part, index) =>
    terms.includes(part) ? (
      <mark className="reading-hl" key={index}>
        {part}
      </mark>
    ) : (
      <React.Fragment key={index}>{part}</React.Fragment>
    )
  );
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const ReadingView: React.FC<ReadingViewProps> = ({
  items,
  ownerId,
  lessonId,
  canGenerate,
  onPlayAudio,
  onRequestLogin,
}) => {
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [passages, setPassages] = useState<ReadingPassage[]>([]);
  const [current, setCurrent] = useState<ReadingPassage | null>(null);

  const visibleItems = useMemo(
    () =>
      items.filter((item) =>
        statusFilter === 'all' ? true : String(item.status) === statusFilter
      ),
    [items, statusFilter]
  );

  // Đổi bài: xoá lựa chọn và tải lịch sử của bài mới.
  useEffect(() => {
    setSelectedIds(new Set());
    setCurrent(null);
    setError('');
  }, [lessonId]);

  useEffect(() => {
    if (!canGenerate || !ownerId || !lessonId) {
      setPassages([]);
      return;
    }
    let cancelled = false;
    setLoadingHistory(true);
    setHistoryError('');
    fetchReadingPassages(ownerId, lessonId)
      .then((list) => {
        if (!cancelled) setPassages(list);
      })
      .catch((err) => {
        if (cancelled) return;
        setPassages([]);
        setHistoryError(
          `${
            err instanceof Error ? err.message : 'Không tải được lịch sử đoạn văn.'
          } Nếu vừa cập nhật, hãy chạy file supabase-reading-passages.sql trong Supabase.`
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingHistory(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canGenerate, ownerId, lessonId]);

  const toggleItem = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const visibleIds = visibleItems.map((item) => item.id);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));

  const toggleSelectVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        visibleIds.forEach((id) => next.delete(id));
      } else {
        visibleIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const clearSelection = () => setSelectedIds(new Set());

  const handleGenerate = useCallback(async () => {
    if (!canGenerate || busy) return;
    if (selectedIds.size < MIN_WORDS) {
      setError(`Chọn ít nhất ${MIN_WORDS} từ vựng để tạo đoạn văn.`);
      return;
    }
    if (selectedIds.size > MAX_WORDS) {
      setError(`Mỗi lần chỉ tạo được đoạn văn từ tối đa ${MAX_WORDS} từ.`);
      return;
    }

    setBusy(true);
    setError('');
    try {
      const passage = await generateReadingPassage(
        ownerId,
        lessonId,
        [...selectedIds].sort((a, b) => a - b)
      );
      setCurrent(passage);
      setPassages((prev) => [passage, ...prev.filter((item) => item.id !== passage.id)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tạo được đoạn văn. Thử lại sau.');
    } finally {
      setBusy(false);
    }
  }, [busy, canGenerate, lessonId, ownerId, selectedIds]);

  const handleDelete = async (passage: ReadingPassage) => {
    if (!window.confirm('Xoá đoạn văn này? Thao tác không hoàn tác được.')) return;
    try {
      await deleteReadingPassage(passage.id);
      setPassages((prev) => prev.filter((item) => item.id !== passage.id));
      if (current?.id === passage.id) setCurrent(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không xoá được đoạn văn.');
    }
  };

  const terms = current ? current.sourceWords.map((word) => word.hanzi) : [];

  return (
    <section className="reading-view">
      <div className="toolbar-card reading-toolbar">
        <div className="reading-toolbar-head">
          <h3>📖 Luyện đọc đoạn văn</h3>
          <p className="reading-hint">
            Chọn từ vựng trong bài, AI sẽ viết một đoạn văn ngắn có nghĩa dùng các từ đó, kèm
            pinyin và bản dịch tiếng Việt.
          </p>
        </div>

        {items.length === 0 ? (
          <p className="reading-empty">Bài học chưa có từ vựng. Hãy thêm từ trước khi luyện đọc.</p>
        ) : (
          <>
            <div className="reading-picker-controls">
              <AppSelect
                value={statusFilter}
                options={STATUS_OPTIONS}
                onChange={setStatusFilter}
                aria-label="Lọc từ theo trạng thái"
              />
              <AppButton className="btn" onClick={toggleSelectVisible} disabled={visibleIds.length === 0}>
                {allVisibleSelected ? 'Bỏ chọn mục này' : 'Chọn tất cả mục này'}
              </AppButton>
              <AppButton className="btn" onClick={clearSelection} disabled={selectedIds.size === 0}>
                Bỏ chọn
              </AppButton>
              <span className="reading-count">
                Đã chọn {selectedIds.size}/{items.length} từ
              </span>
            </div>

            <ul className="reading-word-list">
              {visibleItems.map((item) => (
                <li key={item.id} className="reading-word-row">
                  <label>
                    <input
                      type="checkbox"
                      checked={selectedIds.has(item.id)}
                      onChange={() => toggleItem(item.id)}
                    />
                    <span className="reading-word-hanzi">{item.hanzi}</span>
                    <span className="reading-word-pinyin">{item.pinyin}</span>
                    <span className="reading-word-meaning">{item.meaning}</span>
                  </label>
                </li>
              ))}
              {visibleItems.length === 0 && (
                <li className="reading-empty">Không có từ nào ở trạng thái này.</li>
              )}
            </ul>

            <div className="reading-actions">
              <AppButton
                className="btn btn-primary"
                onClick={canGenerate ? handleGenerate : onRequestLogin}
                disabled={busy || selectedIds.size < MIN_WORDS || selectedIds.size > MAX_WORDS}
              >
                {busy ? (
                  <>
                    <ProgressRing size={16} label="Đang soạn đoạn văn" /> Đang soạn…
                  </>
                ) : (
                  '📖 Tạo đoạn văn'
                )}
              </AppButton>
              {!canGenerate ? (
                <span className="reading-hint">Đăng nhập để tạo đoạn văn bằng AI.</span>
              ) : selectedIds.size < MIN_WORDS ? (
                <span className="reading-hint">Chọn thêm {MIN_WORDS - selectedIds.size} từ nữa.</span>
              ) : (
                <span className="reading-hint">
                  AI thường mất 5–20 giây để viết xong đoạn văn.
                </span>
              )}
            </div>
          </>
        )}
      </div>

      {error && (
        <Alert severity="error" onClose={() => setError('')} sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {current && (
        <article className="reading-result">
          <header className="reading-result-head">
            <h4>{current.title || 'Đoạn văn luyện đọc'}</h4>
            {current.titleMeaning && <p className="reading-title-meaning">{current.titleMeaning}</p>}
            <p className="reading-result-meta">
              {current.sentences.length} câu • {current.sourceWords.length} từ vựng
            </p>
          </header>

          <ol className="reading-sentences">
            {current.sentences.map((sentence, index) => {
              const pinyin = sentence.pinyin || generatePinyin(sentence.hanzi);
              return (
                <li className="reading-sentence" key={`${current.id}-${index}`}>
                  <div className="reading-sentence-main">
                    <p className="reading-hanzi">{highlightWords(sentence.hanzi, terms)}</p>
                    {pinyin && <p className="reading-pinyin">{pinyin}</p>}
                    {sentence.meaning && <p className="reading-meaning">{sentence.meaning}</p>}
                  </div>
                  <AppButton
                    className="btn reading-play"
                    title="Nghe câu này"
                    aria-label="Nghe câu này"
                    onClick={() => onPlayAudio(sentence.hanzi)}
                  >
                    🔊
                  </AppButton>
                </li>
              );
            })}
          </ol>
        </article>
      )}

      <section className="reading-history">
        <h3>📚 Đoạn văn đã tạo</h3>
        {!canGenerate ? (
          <p className="reading-empty">Đăng nhập để lưu và xem lại các đoạn văn đã tạo.</p>
        ) : loadingHistory ? (
          <p className="reading-empty">Đang tải lịch sử…</p>
        ) : historyError ? (
          <Alert severity="warning">{historyError}</Alert>
        ) : passages.length === 0 ? (
          <p className="reading-empty">Chưa có đoạn văn nào. Chọn từ và bấm “Tạo đoạn văn”.</p>
        ) : (
          <ul className="reading-history-list">
            {passages.map((passage) => (
              <li className="reading-history-item" key={passage.id}>
                <div className="reading-history-info">
                  <strong>{passage.title || 'Đoạn văn luyện đọc'}</strong>
                  <span>
                    {passage.sentences.length} câu • {formatDate(passage.createdAt)}
                  </span>
                </div>
                <div className="reading-history-actions">
                  <AppButton className="btn" onClick={() => setCurrent(passage)}>
                    Mở
                  </AppButton>
                  <AppButton
                    className="btn btn-danger"
                    onClick={() => handleDelete(passage)}
                    title="Xoá đoạn văn"
                  >
                    🗑️
                  </AppButton>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
};
