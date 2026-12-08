import React, { useState, useEffect } from 'react';
import { Lesson } from '../types';
import { AppButton } from '../ui/AppButton';

interface MixedQuizLessonSelectorProps {
  isOpen: boolean;
  onClose: () => void;
  onStartQuiz: (lessons: Lesson[]) => void;
  lessons: Lesson[];
}

export const MixedQuizLessonSelector: React.FC<MixedQuizLessonSelectorProps> = ({
  isOpen,
  onClose,
  onStartQuiz,
  lessons,
}) => {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Reset khi mở lại
  useEffect(() => {
    if (isOpen) {
      setSelectedIds(new Set());
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const totalItems = Array.from(selectedIds).reduce((sum, id) => {
    const lesson = lessons.find((l) => l.id === id);
    return sum + (lesson?.items?.length || 0);
  }, 0);

  const toggleLesson = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleStart = () => {
    if (selectedIds.size === 0) return;
    const selectedLessons = lessons.filter((l) => selectedIds.has(l.id));
    onStartQuiz(selectedLessons);
    onClose();
  };

  return (
    <div className="modal-backdrop open" onClick={onClose}>
      <div
        className="modal-dialog"
        role="dialog"
        aria-modal="true"
        style={{ maxWidth: 560 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}>
            🎲 Chọn bài cho Kiểm tra trộn
          </h2>
          <button className="modal-close-btn" onClick={onClose} aria-label="Đóng" type="button">
            ✕
          </button>
        </div>

        <div className="modal-body">
          <p className="modal-hint">
            Chọn một hoặc nhiều bài học. Các từ vựng sẽ được trộn ngẫu nhiên.
          </p>

          {selectedIds.size > 0 && (
            <div className="mixed-quiz-summary">
              <span>✅ Đã chọn <strong>{selectedIds.size}</strong> bài</span>
              <span>📝 Tổng <strong>{totalItems}</strong> từ vựng</span>
            </div>
          )}

          <div className="lesson-selector-list">
            {lessons.map((lesson) => {
              const isSelected = selectedIds.has(lesson.id);
              const itemCount = lesson.items?.length || 0;
              return (
                <label
                  key={lesson.id}
                  className={`lesson-selector-item ${isSelected ? 'selected' : ''}`}
                >
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleLesson(lesson.id)}
                  />
                  <span className="lesson-selector-name">{lesson.name}</span>
                  <span className="lesson-selector-count">{itemCount} từ</span>
                </label>
              );
            })}
          </div>

          {lessons.length === 0 && (
            <p className="empty-hint">Bạn chưa có bài học nào để trộn.</p>
          )}
        </div>

        <div className="modal-footer">
          <AppButton className="btn" onClick={onClose}>
            Hủy
          </AppButton>
          <AppButton
            className="btn btn-primary"
            onClick={handleStart}
            disabled={selectedIds.size === 0}
          >
            {selectedIds.size > 0 ? `Bắt đầu (${selectedIds.size} bài)` : 'Chọn bài để bắt đầu'}
          </AppButton>
        </div>
      </div>
    </div>
  );
};