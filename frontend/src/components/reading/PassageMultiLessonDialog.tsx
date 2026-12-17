import React, { useEffect, useMemo, useState } from 'react';
import { Alert } from '@mui/material';
import { AppButton } from '../../ui/AppButton';
import { AppDialog } from '../../ui/AppDialog';
import { AppSelect } from '../../ui/AppSelect';
import { ProgressRing } from '../ProgressRing';
import {
  loadStoredReadingModel,
  ReadingModelSelect,
  resolveValidReadingModel,
  saveStoredReadingModel,
  useReadingModels,
} from './ReadingModelSelect';
import { ReadingContextSelect } from './ReadingContextSelect';
import { Lesson, ReadingGenerateSource, ReadingPassage } from '../../types';

interface PassageMultiLessonDialogProps {
  isOpen: boolean;
  /** Mọi bài user được xem (của mình + được chia sẻ); chỉ bài từ vựng được dùng. */
  lessons: Lesson[];
  onClose: () => void;
  /** Sinh đoạn văn; resolve → đóng dialog và mở đoạn vừa tạo. `context` trống = AI tự chọn ngữ cảnh. */
  onGenerate: (
    sources: ReadingGenerateSource[],
    model?: string,
    context?: string
  ) => Promise<ReadingPassage>;
  /** Model AI đã chọn từ ngoài ('' = tự động). Không truyền thì dialog tự quản lý + lưu lựa chọn. */
  model?: string;
  onModelChange?: (model: string) => void;
}

/** Ngưỡng chọn từ, khớp backend/src/reading.ts. */
const MIN_WORDS = 3;
const MAX_WORDS = 120;
const MAX_SOURCES = 6;

const STATUS_OPTIONS = [
  { value: 'all', label: 'Tất cả trạng thái' },
  { value: '0', label: 'Chưa thuộc' },
  { value: '1', label: 'Đang ôn' },
  { value: '2', label: 'Đã thuộc' },
];

function lessonKeyOf(lesson: Lesson): string {
  return `${lesson.ownerId || ''}:${lesson.id}`;
}

function wordKeyOf(lesson: Lesson, itemId: number): string {
  return `${lessonKeyOf(lesson)}:${itemId}`;
}

/**
 * Chọn từ từ nhiều bài học để sinh một đoạn văn: mở rộng từng bài,
 * tick từ trong bài. Từ trùng hanzi giữa các bài chỉ tính một lần.
 */
export const PassageMultiLessonDialog: React.FC<PassageMultiLessonDialogProps> = ({
  isOpen,
  lessons,
  onClose,
  onGenerate,
  model: modelProp,
  onModelChange,
}) => {
  const [selectedWords, setSelectedWords] = useState<Set<string>>(new Set());
  // Ngữ cảnh sinh đoạn văn: chỉ giữ trong lần mở dialog này, không lưu trữ.
  const [readingContext, setReadingContext] = useState('');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Model AI: ưu tiên giá trị cha truyền vào; không có thì tự quản lý và lưu ở localStorage.
  const [internalModel, setInternalModel] = useState(loadStoredReadingModel);
  const { models: readingModels, defaultModel } = useReadingModels(isOpen);
  const selectedModel = resolveValidReadingModel(modelProp ?? internalModel, readingModels);

  const vocabLessons = useMemo(
    () =>
      lessons.filter(
        (lesson) =>
          (lesson.kind ?? 'vocab') === 'vocab' && (lesson.items?.length || 0) > 0
      ),
    [lessons]
  );

  // Reset mỗi lần mở (kèm đồng bộ model đã lưu ở nơi khác, ví dụ tab Luyện đọc).
  useEffect(() => {
    if (isOpen) {
      setSelectedWords(new Set());
      setReadingContext('');
      setExpandedKey(null);
      setStatusFilter('all');
      setBusy(false);
      setError('');
      setInternalModel(loadStoredReadingModel());
    }
  }, [isOpen]);

  const { sources, dedupedCount, rawCount, sourceCount } = useMemo(() => {
    const byLesson = new Map<string, ReadingGenerateSource>();
    const hanziSet = new Set<string>();
    let raw = 0;
    for (const lesson of vocabLessons) {
      const key = lessonKeyOf(lesson);
      const itemIds: number[] = [];
      for (const item of lesson.items || []) {
        if (!selectedWords.has(wordKeyOf(lesson, item.id))) continue;
        itemIds.push(item.id);
        raw += 1;
        const hanzi = item.hanzi.trim();
        if (hanzi) hanziSet.add(hanzi);
      }
      if (itemIds.length > 0) {
        byLesson.set(key, {
          ownerId: lesson.ownerId || lesson.id,
          lessonId: lesson.id,
          itemIds: itemIds.sort((a, b) => a - b),
        });
      }
    }
    const list = [...byLesson.values()];
    return { sources: list, dedupedCount: hanziSet.size, rawCount: raw, sourceCount: list.length };
  }, [selectedWords, vocabLessons]);

  const overLimit = dedupedCount > MAX_WORDS;
  const tooManySources = sourceCount > MAX_SOURCES;
  const canGenerate = dedupedCount >= MIN_WORDS && !overLimit && !tooManySources && !busy;

  if (!isOpen) return null;

  const toggleWord = (lesson: Lesson, itemId: number) => {
    const key = wordKeyOf(lesson, itemId);
    setSelectedWords((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleLessonWords = (lesson: Lesson) => {
    const items = lesson.items || [];
    const keys = items.map((item) => wordKeyOf(lesson, item.id));
    setSelectedWords((prev) => {
      const next = new Set(prev);
      const allSelected = keys.every((key) => next.has(key));
      if (allSelected) keys.forEach((key) => next.delete(key));
      else keys.forEach((key) => next.add(key));
      return next;
    });
  };

  const handleModelChange = (model: string) => {
    if (onModelChange) {
      onModelChange(model);
    } else {
      setInternalModel(model);
      saveStoredReadingModel(model);
    }
  };

  const handleGenerate = async () => {
    if (!canGenerate) return;
    setBusy(true);
    setError('');
    try {
      const passage = await onGenerate(
        sources,
        selectedModel || undefined,
        readingContext || undefined
      );
      void passage;
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tạo được đoạn văn. Thử lại sau.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppDialog open onClose={onClose} width={680} role="dialog">
      <div className="modal-header">
        <h2 style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}>
          📖 Tạo đoạn văn từ nhiều bài
        </h2>
        <button className="modal-close-btn" onClick={onClose} aria-label="Đóng" type="button">
          ✕
        </button>
      </div>

      <div className="modal-body">
        <p className="modal-hint">
          Chọn bài rồi tick các từ vựng muốn dùng (tối đa {MAX_SOURCES} bài, {MIN_WORDS}–
          {MAX_WORDS} từ), chọn thêm ngữ cảnh muốn luyện (hoặc để Tự động). AI sẽ viết một
          đoạn văn mạch lạc trong ngữ cảnh đó, CHỈ dùng các từ đã chọn (kèm các từ ngữ pháp
          tối thiểu để nối câu), không thêm từ mới ngoài bài, kèm pinyin và bản dịch tiếng
          Việt.
        </p>

        <div className="reading-model-row">
          <ReadingModelSelect
            value={selectedModel}
            onChange={handleModelChange}
            models={readingModels}
            defaultModel={defaultModel}
            disabled={busy}
          />
        </div>

        <div className="reading-model-row">
          <ReadingContextSelect onChange={setReadingContext} disabled={busy} />
        </div>

        <div className="passage-multi-controls">
          <AppSelect
            value={statusFilter}
            options={STATUS_OPTIONS}
            onChange={setStatusFilter}
            aria-label="Lọc từ theo trạng thái"
          />
          <span className={`reading-count ${overLimit ? 'is-over' : ''}`}>
            Đã chọn {rawCount} từ • {dedupedCount} từ riêng
            {sourceCount > 0 ? ` • ${sourceCount}/${MAX_SOURCES} bài` : ''}
          </span>
          <AppButton
            type="button"
            className="btn"
            onClick={() => setSelectedWords(new Set())}
            disabled={busy || selectedWords.size === 0}
          >
            Bỏ chọn hết
          </AppButton>
        </div>

        {overLimit && (
          <Alert severity="error" sx={{ mb: 1 }}>
            Đã vượt quá {MAX_WORDS} từ riêng — bỏ bớt từ để tạo đoạn văn.
          </Alert>
        )}
        {tooManySources && (
          <Alert severity="warning" sx={{ mb: 1 }}>
            Chọn tối đa {MAX_SOURCES} bài cho một đoạn văn.
          </Alert>
        )}
        {error && (
          <Alert severity="error" onClose={() => setError('')} sx={{ mb: 1 }}>
            {error}
          </Alert>
        )}

        {vocabLessons.length === 0 ? (
          <p className="reading-empty">
            Bạn chưa có bài từ vựng nào. Hãy tạo bài học từ vựng trước khi luyện đọc.
          </p>
        ) : (
          <div className="passage-multi-list">
            {vocabLessons.map((lesson) => {
              const key = lessonKeyOf(lesson);
              const items = lesson.items || [];
              const visibleItems = items.filter((item) =>
                statusFilter === 'all' ? true : String(item.status) === statusFilter
              );
              const lessonSelectedCount = items.filter((item) =>
                selectedWords.has(wordKeyOf(lesson, item.id))
              ).length;
              const allLessonSelected =
                items.length > 0 && lessonSelectedCount === items.length;
              const expanded = expandedKey === key;
              return (
                <section key={key} className="passage-multi-lesson">
                  <div className="passage-multi-lesson-head">
                    <label className="passage-multi-lesson-check">
                      <input
                        type="checkbox"
                        checked={allLessonSelected}
                        ref={(el) => {
                          if (el) {
                            el.indeterminate = lessonSelectedCount > 0 && !allLessonSelected;
                          }
                        }}
                        onChange={() => toggleLessonWords(lesson)}
                        aria-label={`Chọn toàn bộ từ của bài ${lesson.name}`}
                      />
                      <span className="passage-multi-lesson-name">{lesson.name}</span>
                    </label>
                    <span className="passage-multi-lesson-meta">
                      {lessonSelectedCount}/{items.length} từ
                    </span>
                    <AppButton
                      className="btn passage-multi-expand"
                      onClick={() => setExpandedKey(expanded ? null : key)}
                      aria-expanded={expanded}
                    >
                      {expanded ? 'Thu gọn ▴' : 'Chọn từ ▾'}
                    </AppButton>
                  </div>
                  {expanded && (
                    <ul className="reading-word-list passage-multi-words">
                      {visibleItems.map((item) => (
                        <li key={item.id} className="reading-word-row">
                          <label>
                            <input
                              type="checkbox"
                              checked={selectedWords.has(wordKeyOf(lesson, item.id))}
                              onChange={() => toggleWord(lesson, item.id)}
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
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>

      <div className="modal-footer">
        <AppButton className="btn" onClick={onClose} disabled={busy}>
          Hủy
        </AppButton>
        <AppButton
          className="btn btn-primary"
          onClick={handleGenerate}
          disabled={!canGenerate || vocabLessons.length === 0}
        >
          {busy ? (
            <>
              <ProgressRing size={16} label="Đang soạn đoạn văn" /> Đang soạn…
            </>
          ) : dedupedCount < MIN_WORDS ? (
            `📖 Tạo đoạn văn (chọn thêm ${MIN_WORDS - dedupedCount} từ)`
          ) : (
            '📖 Tạo đoạn văn'
          )}
        </AppButton>
      </div>
    </AppDialog>
  );
};
