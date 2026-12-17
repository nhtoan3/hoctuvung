import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert } from '@mui/material';
import { AppButton } from '../../ui/AppButton';
import { AppDialog } from '../../ui/AppDialog';
import { Lesson, LessonRef } from '../../types';
import { lessonRefKey } from '../../utils/folderHelpers';
import {
  loadStoredReadingModel,
  ReadingModelSelect,
  resolveValidReadingModel,
  saveStoredReadingModel,
  useReadingModels,
} from './ReadingModelSelect';

export interface ReadingPassageOptionsInput {
  /** Model đã chọn ('' = tự động theo mặc định máy chủ). */
  model: string;
  /** Các bài nguồn đã tick (bài của chính user). */
  lessonRefs: LessonRef[];
}

interface ReadingPassageOptionsDialogProps {
  isOpen: boolean;
  /** Bài của chính user; dialog tự loại bài hội thoại và bài rỗng cho chắc. */
  lessons: Lesson[];
  /** Id user hiện tại, để điền ownerId khi bài cũ thiếu ownerId. */
  userId?: string;
  onClose: () => void;
  /**
   * Sinh đoạn văn với lựa chọn đã chốt. Throw để hiện lỗi trong dialog
   * và giữ nguyên lựa chọn; resolve thì App đóng dialog và mở đoạn vừa tạo.
   */
  onConfirm: (input: ReadingPassageOptionsInput) => Promise<void>;
}

function lessonKeyOf(lesson: Lesson): string {
  return lessonRefKey(lesson.ownerId, lesson.id);
}

/**
 * Bước 2 khi tạo bài Đoạn văn từ popup "Tạo bài": chọn model AI + checklist
 * các bài từ vựng của mình (mặc định tick sẵn tất cả). Đoạn sinh ra là đoạn
 * dài 200–300 chữ Hán từ toàn bộ từ của các bài đã tick.
 */
export const ReadingPassageOptionsDialog: React.FC<ReadingPassageOptionsDialogProps> = ({
  isOpen,
  lessons,
  userId,
  onClose,
  onConfirm,
}) => {
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [internalModel, setInternalModel] = useState(loadStoredReadingModel);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { models: readingModels, defaultModel } = useReadingModels(isOpen);
  const selectedModel = resolveValidReadingModel(internalModel, readingModels);

  const vocabLessons = useMemo(
    () =>
      lessons.filter(
        (lesson) =>
          (lesson.kind ?? 'vocab') === 'vocab' && (lesson.items?.length || 0) > 0
      ),
    [lessons]
  );

  // Reset mỗi lần mở: tick sẵn tất cả bài (All) và model đã lưu gần nhất.
  useEffect(() => {
    if (isOpen) {
      setSelectedKeys(new Set(vocabLessons.map((lesson) => lessonKeyOf(lesson))));
      setInternalModel(loadStoredReadingModel());
      setBusy(false);
      setError('');
    }
  }, [isOpen, vocabLessons]);

  const selectAllRef = useRef<HTMLInputElement | null>(null);
  const allSelected =
    vocabLessons.length > 0 &&
    vocabLessons.every((lesson) => selectedKeys.has(lessonKeyOf(lesson)));
  const someSelected = vocabLessons.some((lesson) => selectedKeys.has(lessonKeyOf(lesson)));

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected && !allSelected;
    }
  }, [someSelected, allSelected]);

  if (!isOpen) return null;

  const selectedLessons = vocabLessons.filter((lesson) => selectedKeys.has(lessonKeyOf(lesson)));
  const totalWords = selectedLessons.reduce(
    (sum, lesson) => sum + (lesson.items?.length || 0),
    0
  );

  const toggleLesson = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const toggleAllLessons = () => {
    if (allSelected) {
      setSelectedKeys(new Set());
    } else {
      setSelectedKeys(new Set(vocabLessons.map((lesson) => lessonKeyOf(lesson))));
    }
  };

  const handleModelChange = (model: string) => {
    setInternalModel(model);
    saveStoredReadingModel(model);
  };

  const handleClose = () => {
    if (!busy) onClose();
  };

  const handleConfirm = async () => {
    if (busy || selectedLessons.length === 0) return;
    setBusy(true);
    setError('');
    try {
      await onConfirm({
        model: selectedModel,
        lessonRefs: selectedLessons.map((lesson) => ({
          ownerId: lesson.ownerId || userId || '',
          lessonId: lesson.id,
        })),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không sinh được đoạn văn. Thử lại sau.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppDialog
      open
      onClose={handleClose}
      width={560}
      role="dialog"
      labelledBy="reading-options-title"
    >
      <div className="modal-header">
        <h2
          id="reading-options-title"
          style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}
        >
          📖 Chọn model &amp; bài học
        </h2>
        <button
          className="modal-close-btn"
          onClick={handleClose}
          aria-label="Đóng"
          type="button"
          disabled={busy}
        >
          ✕
        </button>
      </div>

      <div className="modal-body">
        <p className="modal-hint">
          Đoạn văn dài khoảng 200–300 chữ Hán sẽ sinh từ toàn bộ từ vựng của các bài đã chọn
          (từ trùng giữa các bài chỉ tính một lần). Tên đoạn do AI tự đặt theo tiêu đề.
        </p>

        <div style={{ marginBottom: 12 }}>
          <ReadingModelSelect
            value={selectedModel}
            onChange={handleModelChange}
            models={readingModels}
            defaultModel={defaultModel}
            disabled={busy}
          />
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            marginBottom: 8,
          }}
        >
          <span className="auth-label">Bài học nguồn</span>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input
              ref={selectAllRef}
              type="checkbox"
              checked={allSelected}
              disabled={busy || vocabLessons.length === 0}
              onChange={toggleAllLessons}
              aria-label="Chọn hoặc bỏ chọn tất cả bài học"
            />
            <span>{allSelected ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}</span>
          </label>
        </div>

        <div className="mixed-quiz-summary">
          <span>
            ✅ Đã chọn <strong>{selectedLessons.length}</strong>/{vocabLessons.length} bài
          </span>
          <span>
            📝 Tổng <strong>{totalWords}</strong> từ vựng
          </span>
        </div>

        <div className="lesson-selector-list">
          {vocabLessons.map((lesson) => {
            const key = lessonKeyOf(lesson);
            const isSelected = selectedKeys.has(key);
            const itemCount = lesson.items?.length || 0;
            return (
              <label
                key={key}
                className={`lesson-selector-item ${isSelected ? 'selected' : ''}`}
              >
                <input
                  type="checkbox"
                  checked={isSelected}
                  disabled={busy}
                  onChange={() => toggleLesson(key)}
                />
                <span className="lesson-selector-name">{lesson.name}</span>
                <span className="lesson-selector-count">{itemCount} từ</span>
              </label>
            );
          })}
        </div>

        {vocabLessons.length === 0 && (
          <p className="empty-hint">
            Bạn chưa có bài từ vựng nào có từ để sinh đoạn văn. Hãy thêm từ vào bài học trước.
          </p>
        )}

        {error && (
          <Alert severity="error" style={{ marginTop: 12 }}>
            {error}
          </Alert>
        )}
      </div>

      <div className="modal-footer">
        <AppButton className="btn" onClick={handleClose} disabled={busy}>
          Hủy
        </AppButton>
        <AppButton
          className="btn btn-primary"
          onClick={handleConfirm}
          disabled={busy || selectedLessons.length === 0}
          style={{ fontWeight: 700 }}
        >
          {busy
            ? '⏳ Đang sinh đoạn văn (có thể mất một lúc)…'
            : `📖 Sinh đoạn văn${selectedLessons.length > 0 ? ` (${selectedLessons.length} bài)` : ''}`}
        </AppButton>
      </div>
    </AppDialog>
  );
};
