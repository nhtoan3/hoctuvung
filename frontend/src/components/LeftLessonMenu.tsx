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
  const [open, setOpen] = React.useState(true);

  return open ? (
    <div
      style={{
        position: 'fixed',
        left: 0,
        top: 0,
        bottom: 0,
        width: '280px',
        background: 'var(--bg)',
        borderRight: '1px solid',
        zIndex: 100,
        padding: '20px',
      }}
    >
      <div style={{ marginBottom: '16px' }}>
        <strong>Tuvung</strong>
        <button
          style={{ marginLeft: '8px', padding: '4px 8px' }}
          onClick={() => setOpen(false)}
        >
          ✕
        </button>
      </div>

      <div style={{ marginBottom: '12px' }}>
        <strong>Công khai</strong>
        {publicLessons.length > 0 ? (
          publicLessons.map((lesson) => (
            <div
              key={lesson.ownerId + ':' + lesson.id}
              style={{ margin: '4px 0', padding: '4px 0', borderBottom: '1px solid' }}
            >
              <a
                href="#"
                style={{ color: 'var(--text)', textDecoration: 'none' }}
                onClick={() => {
                  const key = lesson.ownerId + ':' + lesson.id;
                  onLessonSelect(lesson);
                  setOpen(false);
                }}
              >
                {lesson.name}
              </a>
            </div>
          ))
        ) : (
          <span>Chưa có bài công khai</span>
        )}
      </div>

      {ownLessons.length > 0 ? (
        <div>
          <strong>Bài học của tôi</strong>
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
                  setOpen(false);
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
      ) : (
        <p style={{ margin: '8px 0' }}>Chưa có bài học</p>
      )}
    </div>
  ) : null;
};