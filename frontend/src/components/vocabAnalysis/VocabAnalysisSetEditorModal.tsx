import React, { useEffect, useMemo, useState } from 'react';
import { Alert } from '@mui/material';
import { AppButton } from '../../ui/AppButton';
import { AppDialog } from '../../ui/AppDialog';
import { AppSelect } from '../../ui/AppSelect';
import { AppTextField } from '../../ui/AppTextField';
import { LoadingOverlay } from '../LoadingOverlay';
import {
  loadStoredReadingModel,
  ReadingModelSelect,
  resolveValidReadingModel,
  useReadingModels,
} from '../reading/ReadingModelSelect';
import {
  Lesson,
  VocabAnalysisFolder,
  VocabAnalysisSet,
  VocabAnalysisSetDetail,
  VocabAnalysisSource,
} from '../../types';

/** Giới hạn lựa chọn, khớp backend/src/services/vocabAnalysisLibraryService.ts. */
export const MAX_VOCAB_ANALYSIS_SOURCES = 20;
export const MAX_VOCAB_ANALYSIS_WORDS = 300;

const STATUS_OPTIONS = [
  { value: 'all', label: 'Tất cả trạng thái' },
  { value: '0', label: 'Chưa thuộc' },
  { value: '1', label: 'Đang ôn' },
  { value: '2', label: 'Đã thuộc' },
];

function lessonKeyOf(lesson: Lesson): string {
  return `${lesson.ownerId || lesson.id}:${lesson.id}`;
}

function wordKeyOf(lesson: Lesson, itemId: number): string {
  return `${lessonKeyOf(lesson)}:${itemId}`;
}

/** Tách khóa `${ownerId}:${lessonId}:${itemId}` (ownerId/lessonId không chứa dấu `:`). */
function parseWordKey(key: string): { ownerId: string; lessonId: string; itemId: number } | null {
  const parts = key.split(':');
  if (parts.length < 3) return null;
  const itemId = Number(parts.pop());
  const lessonId = parts.pop() || '';
  const ownerId = parts.join(':');
  if (!ownerId || !lessonId || !Number.isInteger(itemId) || itemId <= 0) return null;
  return { ownerId, lessonId, itemId };
}

/** Dựng danh sách nguồn từ tập khóa từ đã chọn (gộp theo ownerId+lessonId). */
function buildSources(selectedWords: Set<string>): VocabAnalysisSource[] {
  const byLesson = new Map<string, { ownerId: string; lessonId: string; itemIds: number[] }>();
  for (const key of selectedWords) {
    const parsed = parseWordKey(key);
    if (!parsed) continue;
    const mapKey = `${parsed.ownerId}:${parsed.lessonId}`;
    const bucket = byLesson.get(mapKey);
    if (bucket) {
      if (!bucket.itemIds.includes(parsed.itemId)) bucket.itemIds.push(parsed.itemId);
    } else {
      byLesson.set(mapKey, {
        ownerId: parsed.ownerId,
        lessonId: parsed.lessonId,
        itemIds: [parsed.itemId],
      });
    }
  }
  return [...byLesson.values()].map((bucket) => ({
    ...bucket,
    itemIds: [...bucket.itemIds].sort((a, b) => a - b),
  }));
}

interface VocabAnalysisSetEditorModalProps {
  open: boolean;
  /** Folder đích khi tạo mới (null = chưa xếp folder). */
  folderId: string | null;
  folders: VocabAnalysisFolder[];
  /** Mọi bài user được xem (của mình + được chia sẻ); chỉ bài từ vựng được dùng. */
  lessons: Lesson[];
  /** Bài phân tích đang sửa (null = tạo mới). */
  initial?: VocabAnalysisSet | null;
  onCancel: () => void;
  onSave: (input: {
    id?: string;
    folderId: string | null;
    name: string;
    model: string;
    sources: VocabAnalysisSource[];
  }) => Promise<VocabAnalysisSetDetail>;
}

/**
 * Popup tạo/sửa bài phân tích từ vựng: tên, folder, model AI và lựa chọn từ
 * từ nhiều bài từ vựng. Sửa bài thì prefill lại lựa chọn từ `initial.sources`.
 */
export const VocabAnalysisSetEditorModal: React.FC<VocabAnalysisSetEditorModalProps> = ({
  open,
  folderId,
  folders,
  lessons,
  initial = null,
  onCancel,
  onSave,
}) => {
  const { models, defaultModel } = useReadingModels(open);
  const [name, setName] = useState('');
  const [selectedFolderId, setSelectedFolderId] = useState('');
  const [model, setModel] = useState(() => loadStoredReadingModel());
  const [selectedWords, setSelectedWords] = useState<Set<string>>(new Set());
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Mỗi lần mở: nạp lại tên/folder/model/lựa chọn từ bài đang sửa (hoặc rỗng khi tạo mới).
  useEffect(() => {
    if (!open) return;
    setName(initial?.name || '');
    setSelectedFolderId(initial ? initial.folderId || '' : folderId || '');
    setModel(initial ? initial.model ?? '' : loadStoredReadingModel());
    const keys = new Set<string>();
    for (const source of initial?.sources || []) {
      for (const itemId of source.itemIds || []) {
        keys.add(`${source.ownerId}:${source.lessonId}:${itemId}`);
      }
    }
    setSelectedWords(keys);
    setExpandedKey(null);
    setStatusFilter('all');
    setError('');
    setSubmitting(false);
  }, [open, initial, folderId]);

  useEffect(() => {
    if (!open || models.length === 0) return;
    setModel((prev) => resolveValidReadingModel(prev, models));
  }, [models, open]);

  const vocabLessons = useMemo(
    () =>
      lessons.filter(
        (lesson) => (lesson.kind ?? 'vocab') === 'vocab' && (lesson.items?.length || 0) > 0
      ),
    [lessons]
  );

  const sources = useMemo(() => buildSources(selectedWords), [selectedWords]);

  const { dedupedCount, rawCount, sourceCount } = useMemo(() => {
    const hanziSet = new Set<string>();
    const selectedLessonKeys = new Set<string>();
    let raw = 0;
    for (const lesson of vocabLessons) {
      const lessonKey = lessonKeyOf(lesson);
      for (const item of lesson.items || []) {
        if (!selectedWords.has(wordKeyOf(lesson, item.id))) continue;
        raw += 1;
        selectedLessonKeys.add(lessonKey);
        const hanzi = item.hanzi.trim();
        if (hanzi) hanziSet.add(hanzi);
      }
    }
    // Từ của bài nguồn đã bị xóa vẫn còn trong sources (giữ nguyên snapshot khi chỉ đổi tên).
    for (const source of sources) selectedLessonKeys.add(`${source.ownerId}:${source.lessonId}`);
    return {
      dedupedCount: hanziSet.size,
      rawCount: raw,
      sourceCount: selectedLessonKeys.size,
    };
  }, [selectedWords, vocabLessons, sources]);

  const overLimit = dedupedCount > MAX_VOCAB_ANALYSIS_WORDS;
  const tooManySources = sourceCount > MAX_VOCAB_ANALYSIS_SOURCES;
  const folderOptions = useMemo(
    () => [
      { value: '', label: '— Chưa xếp folder —' },
      ...folders.map((folder) => ({ value: folder.id, label: `📁 ${folder.name}` })),
    ],
    [folders]
  );
  const folderValue = folders.some((folder) => folder.id === selectedFolderId)
    ? selectedFolderId
    : '';

  if (!open) return null;

  const toggleWord = (lesson: Lesson, itemId: number) => {
    const key = wordKeyOf(lesson, itemId);
    setSelectedWords((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    if (error) setError('');
  };

  const toggleLessonWords = (lesson: Lesson) => {
    const items = lesson.items || [];
    const keys = items.map((item) => wordKeyOf(lesson, item.id));
    setSelectedWords((prev) => {
      const next = new Set(prev);
      const allSelected = keys.length > 0 && keys.every((key) => next.has(key));
      if (allSelected) keys.forEach((key) => next.delete(key));
      else keys.forEach((key) => next.add(key));
      return next;
    });
    if (error) setError('');
  };

  const handleSelectAll = () => {
    const next = new Set(selectedWords);
    const lessonKeys = new Set<string>();
    for (const key of next) {
      const parsed = parseWordKey(key);
      if (parsed) lessonKeys.add(`${parsed.ownerId}:${parsed.lessonId}`);
    }
    const countedHanzi = new Set<string>();
    for (const lesson of vocabLessons) {
      for (const item of lesson.items || []) {
        if (!next.has(wordKeyOf(lesson, item.id))) continue;
        const hanzi = item.hanzi.trim();
        if (hanzi) countedHanzi.add(hanzi);
      }
    }
    for (const lesson of vocabLessons) {
      const lessonKey = lessonKeyOf(lesson);
      const isNewLesson = !lessonKeys.has(lessonKey);
      if (isNewLesson && lessonKeys.size >= MAX_VOCAB_ANALYSIS_SOURCES) continue;
      let addedInLesson = false;
      for (const item of lesson.items || []) {
        const key = wordKeyOf(lesson, item.id);
        if (next.has(key)) continue;
        const hanzi = item.hanzi.trim();
        if (!hanzi) continue;
        if (!countedHanzi.has(hanzi) && countedHanzi.size >= MAX_VOCAB_ANALYSIS_WORDS) break;
        next.add(key);
        countedHanzi.add(hanzi);
        addedInLesson = true;
      }
      if (addedInLesson && isNewLesson) lessonKeys.add(lessonKey);
    }
    setSelectedWords(next);
    if (error) setError('');
  };

  const handleCancel = () => {
    if (submitting) return;
    onCancel();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Vui lòng nhập tên bài phân tích.');
      return;
    }
    if (sources.length === 0 || dedupedCount === 0) {
      setError('Chọn ít nhất một từ vựng từ các bài học để phân tích.');
      return;
    }
    if (tooManySources) {
      setError(`Mỗi bài phân tích chỉ chọn tối đa ${MAX_VOCAB_ANALYSIS_SOURCES} bài học.`);
      return;
    }
    if (overLimit) {
      setError(`Mỗi bài phân tích chỉ chọn tối đa ${MAX_VOCAB_ANALYSIS_WORDS} từ riêng.`);
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await onSave({
        ...(initial?.id ? { id: initial.id } : {}),
        folderId: folderValue || null,
        name: trimmedName,
        model,
        sources,
      });
      onCancel();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Không lưu được bài phân tích.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppDialog
      open
      onClose={handleCancel}
      width={720}
      role="dialog"
      labelledBy="vocab-analysis-editor-title"
    >
      <LoadingOverlay show={submitting} label="Đang lưu bài phân tích…" />
      <div className="modal-header">
        <div>
          <h2
            id="vocab-analysis-editor-title"
            style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}
          >
            {initial ? '✏️ Sửa bài phân tích' : '➕ Tạo bài phân tích'}
          </h2>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            {initial
              ? 'Đổi tên, folder hoặc model AI giữ nguyên kết quả đã lưu; đổi lựa chọn từ vựng sẽ tạo lại snapshot từ và phân tích lại các từ đã chọn.'
              : 'Chọn một hoặc nhiều bài từ vựng rồi tick các từ muốn phân tích. Khi lưu, AI phân tích cấu tạo từng từ và từ tương đồng, kết quả được lưu vào thư viện.'}
          </p>
        </div>
        <button
          type="button"
          className="modal-close-btn"
          onClick={handleCancel}
          title="Đóng"
          disabled={submitting}
        >
          ✕
        </button>
      </div>

      <form className="modal-body" onSubmit={handleSubmit}>
        <div className="vocab-analysis-editor">
          <div className="vocab-analysis-editor-row">
            <label className="auth-label" htmlFor="vocab-analysis-set-name">
              Tên bài phân tích
            </label>
            <div className="vocab-analysis-editor-control">
              <AppTextField
                id="vocab-analysis-set-name"
                fullWidth
                type="text"
                value={name}
                disabled={submitting}
                placeholder="vd: Phân tích từ vựng HSK2"
                slotProps={{ htmlInput: { maxLength: 120 } }}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError('');
                }}
              />
            </div>
          </div>

          <div className="vocab-analysis-editor-row">
            <label className="auth-label" htmlFor="vocab-analysis-set-folder">
              Folder
            </label>
            <div className="vocab-analysis-editor-control">
              <AppSelect
                id="vocab-analysis-set-folder"
                value={folderValue}
                options={folderOptions}
                onChange={(value) => setSelectedFolderId(value)}
                disabled={submitting}
                aria-label="Chọn folder cho bài phân tích"
                fullWidth
              />
            </div>
          </div>

          <div className="vocab-analysis-editor-row">
            <span className="auth-label">Model AI</span>
            <div className="vocab-analysis-editor-control">
              <ReadingModelSelect
                value={model}
                onChange={(next) => setModel(next)}
                models={models}
                defaultModel={defaultModel}
                disabled={submitting}
                ariaLabel="Chọn model AI phân tích từ vựng"
              />
            </div>
          </div>

          <p className="vocab-analysis-hint">
            Chọn bài rồi tick các từ muốn phân tích (tối đa {MAX_VOCAB_ANALYSIS_SOURCES} bài,{' '}
            {MAX_VOCAB_ANALYSIS_WORDS} từ riêng sau khi gộp từ trùng). Từ trùng chữ Hán giữa các
            bài chỉ tính một lần.
          </p>

          <div className="passage-multi-controls">
            <AppSelect
              value={statusFilter}
              options={STATUS_OPTIONS}
              onChange={setStatusFilter}
              aria-label="Lọc từ theo trạng thái"
              disabled={submitting}
            />
            <span className={`reading-count ${overLimit ? 'is-over' : ''}`}>
              Đã chọn {rawCount} từ • {dedupedCount}/{MAX_VOCAB_ANALYSIS_WORDS} từ riêng
              {sourceCount > 0 ? ` • ${sourceCount}/${MAX_VOCAB_ANALYSIS_SOURCES} bài` : ''}
            </span>
            <AppButton
              type="button"
              className="btn"
              onClick={handleSelectAll}
              disabled={submitting || vocabLessons.length === 0}
            >
              Chọn tất cả
            </AppButton>
            <AppButton
              type="button"
              className="btn"
              onClick={() => setSelectedWords(new Set())}
              disabled={submitting || selectedWords.size === 0}
            >
              Bỏ chọn hết
            </AppButton>
          </div>

          {overLimit && (
            <Alert severity="error" sx={{ mb: 1 }}>
              Đã vượt quá {MAX_VOCAB_ANALYSIS_WORDS} từ riêng — bỏ bớt từ để lưu bài phân tích.
            </Alert>
          )}
          {tooManySources && (
            <Alert severity="warning" sx={{ mb: 1 }}>
              Chọn tối đa {MAX_VOCAB_ANALYSIS_SOURCES} bài cho một bài phân tích.
            </Alert>
          )}

          {vocabLessons.length === 0 ? (
            <p className="reading-empty">
              Bạn chưa có bài từ vựng nào có từ. Hãy tạo hoặc nhập từ vựng trước khi phân tích.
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
                const allLessonSelected = items.length > 0 && lessonSelectedCount === items.length;
                const expanded = expandedKey === key;
                return (
                  <section key={key} className="passage-multi-lesson">
                    <div className="passage-multi-lesson-head">
                      <label className="passage-multi-lesson-check">
                        <input
                          type="checkbox"
                          checked={allLessonSelected}
                          disabled={submitting}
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
                        type="button"
                        disabled={submitting}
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
                                disabled={submitting}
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

          {error && (
            <Alert severity="error" onClose={() => setError('')} sx={{ mt: 1 }}>
              {error}
            </Alert>
          )}
        </div>

        <div className="modal-footer" style={{ padding: '10px 0 0' }}>
          <AppButton type="button" className="btn" onClick={handleCancel} disabled={submitting}>
            Hủy
          </AppButton>
          <AppButton
            type="submit"
            className="btn btn-primary"
            disabled={
              submitting ||
              vocabLessons.length === 0 ||
              dedupedCount === 0 ||
              overLimit ||
              tooManySources
            }
          >
            {submitting
              ? '⏳ Đang lưu…'
              : initial
                ? '💾 Lưu thay đổi'
                : `💾 Lưu bài phân tích (${dedupedCount} từ)`}
          </AppButton>
        </div>
      </form>
    </AppDialog>
  );
};
