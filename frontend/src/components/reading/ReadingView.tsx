import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert } from '@mui/material';
import { AppButton } from '../../ui/AppButton';
import { AppSelect } from '../../ui/AppSelect';
import { ProgressRing } from '../ProgressRing';
import { PassageMultiLessonDialog } from './PassageMultiLessonDialog';
import {
  loadStoredReadingModel,
  ReadingModelSelect,
  resolveValidReadingModel,
  saveStoredReadingModel,
  useReadingModels,
} from './ReadingModelSelect';
import { ReadingContextSelect } from './ReadingContextSelect';
import { ReadingHistorySection } from './ReadingHistorySection';
import {
  Lesson,
  ReadingGenerateSource,
  ReadingPassage,
  VocabItem,
} from '../../types';
import {
  deleteReadingPassage,
  fetchMyReadingPassages,
  generateReadingPassage,
  generateReadingPassageMulti,
} from '../../utils/apiClient';

interface ReadingViewProps {
  items: VocabItem[];
  ownerId: string;
  lessonId: string;
  /** Mọi bài user được xem (để chọn từ nhiều bài). */
  availableLessons?: Lesson[];
  /** Chỉ người đã đăng nhập mới được gọi AI. */
  canGenerate: boolean;
  currentUserId?: string;
  onPlayAudio: (text: string) => void;
  onRequestLogin: () => void;
  /** Mở hộp thoại chia sẻ của App cho đoạn văn. */
  onSharePassage?: (passage: ReadingPassage) => void;
  /** Mở đoạn văn ở màn hình riêng (route /reading/:passageId). */
  onOpenPassage?: (passage: ReadingPassage) => void;
  /** Báo App tải lại danh sách đoạn văn sau khi tạo/xoá. */
  onPassagesChanged?: () => void;
}

/** Ngưỡng chọn từ, khớp với backend/src/reading.ts. */
const MIN_WORDS = 3;
const MAX_WORDS = 120;

const STATUS_OPTIONS = [
  { value: 'all', label: 'Tất cả trạng thái' },
  { value: '0', label: 'Chưa thuộc' },
  { value: '1', label: 'Đang ôn' },
  { value: '2', label: 'Đã thuộc' },
];

export const ReadingView: React.FC<ReadingViewProps> = ({
  items,
  ownerId,
  lessonId,
  availableLessons = [],
  canGenerate,
  currentUserId,
  onPlayAudio,
  onRequestLogin,
  onSharePassage,
  onOpenPassage,
  onPassagesChanged,
}) => {
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [historyError, setHistoryError] = useState('');
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [passages, setPassages] = useState<ReadingPassage[]>([]);
  const [multiDialogOpen, setMultiDialogOpen] = useState(false);
  // Model AI sinh đoạn văn: '' = tự động (mặc định máy chủ + dự phòng free).
  const [storedModel, setStoredModel] = useState(loadStoredReadingModel);
  const { models: readingModels, defaultModel } = useReadingModels(canGenerate);
  const readingModel = resolveValidReadingModel(storedModel, readingModels);
  const handleReadingModelChange = useCallback((model: string) => {
    setStoredModel(model);
    saveStoredReadingModel(model);
  }, []);
  // Ngữ cảnh sinh đoạn văn: chỉ giữ trong phiên (không lưu localStorage như model).
  const [readingContext, setReadingContext] = useState('');

  const visibleItems = useMemo(
    () =>
      items.filter((item) =>
        statusFilter === 'all' ? true : String(item.status) === statusFilter
      ),
    [items, statusFilter]
  );

  // Lịch sử toàn bộ đoạn của user; lọc theo bài đang mở khi hiển thị.
  useEffect(() => {
    if (!canGenerate) {
      setPassages([]);
      return;
    }
    let cancelled = false;
    setLoadingHistory(true);
    setHistoryError('');
    fetchMyReadingPassages()
      .then((list) => {
        if (!cancelled) setPassages(list);
      })
      .catch((err) => {
        if (cancelled) return;
        setPassages([]);
        setHistoryError(
          `${
            err instanceof Error ? err.message : 'Không tải được lịch sử đoạn văn.'
          } Nếu vừa cập nhật, hãy chạy các file supabase-reading-passages.sql, supabase-reading-passages-extend.sql và supabase-reading-passages-questions.sql trong Supabase.`
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingHistory(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canGenerate]);

  const lessonPassages = useMemo(
    () =>
      passages.filter((passage) =>
        (passage.sourceRefs || []).some(
          (ref) => ref.ownerId === ownerId && ref.lessonId === lessonId
        )
      ),
    [passages, ownerId, lessonId]
  );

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

  const adoptPassage = useCallback(
    (passage: ReadingPassage) => {
      setPassages((prev) => [passage, ...prev.filter((item) => item.id !== passage.id)]);
      onPassagesChanged?.();
      // Vừa tạo xong: chuyển thẳng sang màn hình đọc riêng của đoạn văn.
      onOpenPassage?.(passage);
    },
    [onPassagesChanged, onOpenPassage]
  );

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
        [...selectedIds].sort((a, b) => a - b),
        readingModel || undefined,
        readingContext || undefined
      );
      adoptPassage(passage);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tạo được đoạn văn. Thử lại sau.');
    } finally {
      setBusy(false);
    }
  }, [
    adoptPassage,
    busy,
    canGenerate,
    lessonId,
    ownerId,
    readingContext,
    readingModel,
    selectedIds,
  ]);

  const handleGenerateMulti = useCallback(
    async (sources: ReadingGenerateSource[], model?: string, context?: string) => {
      const passage = await generateReadingPassageMulti(
        sources,
        model ?? (readingModel || undefined),
        context
      );
      adoptPassage(passage);
      return passage;
    },
    [adoptPassage, readingModel]
  );

  const handleDelete = async (passage: ReadingPassage) => {
    if (!window.confirm('Xoá đoạn văn này? Thao tác không hoàn tác được.')) return;
    try {
      await deleteReadingPassage(passage.id);
      setPassages((prev) => prev.filter((item) => item.id !== passage.id));
      onPassagesChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không xoá được đoạn văn.');
    }
  };

  return (
    <section className="reading-view">
      <div className="toolbar-card reading-toolbar">
        <div className="reading-toolbar-head">
          <h3>📖 Luyện đọc đoạn văn</h3>
          <p className="reading-hint">
            Chọn từ vựng trong bài này hoặc gộp nhiều bài, chọn thêm ngữ cảnh muốn luyện
            (hoặc để Tự động) — AI sẽ viết một đoạn văn mạch lạc trong ngữ cảnh đó, CHỈ dùng
            các từ đã chọn (kèm các từ ngữ pháp tối thiểu để nối câu), không thêm từ mới
            ngoài bài, kèm pinyin và bản dịch tiếng Việt.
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
              <AppButton
                className="btn"
                onClick={canGenerate ? () => setMultiDialogOpen(true) : onRequestLogin}
                disabled={busy || availableLessons.length === 0}
                title="Chọn từ từ nhiều bài học"
              >
                📚 Tạo từ nhiều bài
              </AppButton>
              <ReadingModelSelect
                value={readingModel}
                onChange={handleReadingModelChange}
                models={readingModels}
                defaultModel={defaultModel}
                disabled={!canGenerate || busy}
              />
              <ReadingContextSelect
                onChange={setReadingContext}
                disabled={!canGenerate || busy}
              />
              {!canGenerate ? (
                <span className="reading-hint">Đăng nhập để tạo đoạn văn bằng AI.</span>
              ) : selectedIds.size < MIN_WORDS ? (
                <span className="reading-hint">Chọn thêm {MIN_WORDS - selectedIds.size} từ nữa.</span>
              ) : (
                <span className="reading-hint">
                  AI thường mất 5–20 giây để viết xong đoạn văn. Nếu model đang bận, máy chủ
                  tự chuyển sang model free khác.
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

      {!canGenerate ? (
        <p className="reading-empty">Đăng nhập để lưu và xem lại các đoạn văn đã tạo.</p>
      ) : historyError ? (
        <Alert severity="warning">{historyError}</Alert>
      ) : loadingHistory ? (
        <p className="reading-empty">Đang tải lịch sử…</p>
      ) : (
        <ReadingHistorySection
          passages={lessonPassages}
          currentUserId={currentUserId}
          title={
            <>
              <span aria-hidden="true">📚</span> Đoạn văn liên quan bài này
            </>
          }
          emptyText="Chưa có đoạn văn nào dùng từ của bài này. Chọn từ và bấm “Tạo đoạn văn”."
          onOpen={(passage) => onOpenPassage?.(passage)}
          onShare={onSharePassage}
          onDelete={handleDelete}
        />
      )}

      <PassageMultiLessonDialog
        isOpen={multiDialogOpen}
        lessons={availableLessons}
        onClose={() => setMultiDialogOpen(false)}
        onGenerate={handleGenerateMulti}
        model={readingModel}
        onModelChange={handleReadingModelChange}
      />
    </section>
  );
};
