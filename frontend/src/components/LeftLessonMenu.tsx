import React from 'react';
import { Lesson } from '../types';

interface LeftLessonMenuProps {
  ownLessons: Lesson[];
  sharedLessons: Lesson[];
  publicLessons: Lesson[];
  activeLesson: Lesson | null;
  setActiveKey: (key: string) => void;
  user: any | null;
  isAdmin: boolean;
  onLessonSelect: (lesson: Lesson) => void;
}

export const LeftLessonMenu: React.FC<LeftLessonMenuProps> = ({
  ownLessons,
  sharedLessons,
  publicLessons,
  activeLesson,
  setActiveKey,
  user,
  isAdmin,
  onLessonSelect,
}) => {
  const [isMenuOpen, setIsMenuOpen] = React.useState(false);

  return isMenuOpen ? (
    <div style={{ padding: '20px', maxHeight: '80vh', overflowY: 'auto' }}>
      <h3 style={{ margin: '0 0 12px 0', fontSize: '1.2rem' }}>Tuvung</h3>
      <p style={{ margin: '0 0 12px 0' }}>Chọn bài học</p>
      <button
        style={{ marginBottom: '12px' }}
        onClick={() => setIsMenuOpen(false)}
      >
        Đóng
      </button>

      {/* Danh sách bài công khai */}
      {publicLessons.length > 0 && (
        <div style={{ marginBottom: '12px' }}>
          <strong style={{ color: 'var(--primary)' }}>Công khai</strong>
          {publicLessons.map((lesson) => (
            <div
              key={lesson.ownerId + ':' + lesson.id}
              style={{
                margin: '4px 0',
                padding: '4px 0',
                borderBottom: '1px solid var(--border)',
              }}
            >
              <a
                href="#"
                style={{ color: 'var(--text)', textDecoration: 'none' }}
                onClick={() => {
                  const key = lesson.ownerId + ':' + lesson.id;
                  onLessonSelect(lesson);
                  setIsMenuOpen(false);
                }}
              >
                {lesson.name}
              </a>
            </div>
          ))}
        </div>
      )}

      {/* Danh sách bài của tôi */}
      {ownLessons.length > 0 && (
        <div>
          <strong style={{ color: 'var(--primary)' }}>Bài học của tôi</strong>
          <select
            style={{ width: '100%', padding: '8px', marginTop: '4px' }}
            onChange={(e) => {
              const key = e.target.value;
              if (key && key !== 'none') {
                const parts = key.split(':');
                const ownerId = parts[0];
                const lessonId = parts[1];
                const lesson = ownLessons.find(
                  (l) => l.ownerId === ownerId && String(l.id) === lessonId
                );
                if (lesson) {
                  onLessonSelect(lesson);
                  setIsMenuOpen(false);
                }
              }
            }}
          >
            <option value="none">--- Chọn bài ---</option>
            {ownLessons.map((lesson) => (
              <option key={lesson.ownerId + ':' + lesson.id} value={lesson.ownerId + ':' + lesson.id}>
                {lesson.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {ownLessons.length === 0 && (
        <p style={{ margin: '8px 0', color: 'var(--text-muted)' }}>
          Chưa có bài học
        </p>
      )}
    </div>
  ) : null;
};