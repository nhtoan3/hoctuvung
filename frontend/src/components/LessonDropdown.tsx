import React, { useEffect, useRef, useState } from 'react';
import { Lesson } from '../types';
import { lessonRefKey } from '../utils/folderHelpers';

interface LessonDropdownProps {
  lessons: Lesson[];
  activeKey: string;
  onSelect: (lesson: Lesson) => void;
  /** Ghi chú thêm bên cạnh tên bài (số từ / trạng thái chia sẻ). */
  formatMeta?: (lesson: Lesson) => string;
}

/**
 * Dropdown chọn bài học tự vẽ để danh sách luôn mở xuống dưới ô chọn,
 * thay vì để trình duyệt tự quyết định vị trí popup của thẻ <select>.
 */
export const LessonDropdown: React.FC<LessonDropdownProps> = ({
  lessons,
  activeKey,
  onSelect,
  formatMeta,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // Đổi bài (kể cả bằng nút Back của trình duyệt) thì đóng danh sách.
  useEffect(() => {
    setOpen(false);
  }, [activeKey]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const active =
    lessons.find((lesson) => lessonRefKey(lesson.ownerId, lesson.id) === activeKey) ||
    lessons[0] ||
    null;
  const metaOf = (lesson: Lesson) =>
    formatMeta ? formatMeta(lesson) : `${lesson.items.length} từ`;

  return (
    <div className="lesson-dropdown" ref={rootRef}>
      <button
        type="button"
        className={`lesson-dropdown-trigger ${open ? 'open' : ''}`}
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={active ? `Chọn bài học — đang mở "${active.name}"` : 'Chọn bài học'}
      >
        <span className="lesson-dropdown-current">
          {active ? active.name : 'Chưa có bài học'}
        </span>
        <span className="lesson-dropdown-caret" aria-hidden="true">
          ▾
        </span>
      </button>

      {open && (
        <ul className="lesson-dropdown-menu" role="listbox" aria-label="Danh sách bài học">
          {lessons.map((lesson) => {
            const key = lessonRefKey(lesson.ownerId, lesson.id);
            const selected = key === activeKey;
            return (
              <li key={key} role="option" aria-selected={selected}>
                <button
                  type="button"
                  className={`lesson-dropdown-option ${selected ? 'active' : ''}`}
                  onClick={() => {
                    setOpen(false);
                    onSelect(lesson);
                  }}
                >
                  <span className="lesson-dropdown-name">{lesson.name}</span>
                  <span className="lesson-dropdown-option-meta">{metaOf(lesson)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
