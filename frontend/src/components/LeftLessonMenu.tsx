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
  /** Xử lý chọn bài học và đóng menu */
  const handleSelect = (lesson: Lesson) => {
    const key = lesson.ownerId + ':' + lesson.id;
    onLessonSelect(lesson);
    setActiveKey(key);
  };

  return (
    <div
      style={{
        position: 'fixed',
        left: 0,
        top: 0,
        bottom: 0,
        width: '280px',
        background: 'var(--bg)',
        borderRight: '1px solid var(--border)',
        zIndex: 100,
        padding: '20px',
        overflowY: 'auto',
      }}
    >
      <div style={{ marginBottom: '18px' }}>
        <strong style={{ fontSize: '1.1rem', color: 'var(--primary)' }}>Tuvung</strong>
        <button
          style={{
            padding: '4px 8px',
            marginLeft: '8px',
            fontSize: '0.7rem',
            cursor: 'pointer',
          }}
          onClick={() => {}}
        >
          📚
        </button>
      </div>

      {/* --- PHẦN 1: TRANG CHỦ --- */}
      <div style={{ marginBottom: '18px' }}>
        <strong style={{ fontSize: '0.85rem', color: 'var(--primary)' }}>Trang chủ</strong>

        {/* Widget bài công khai (🌐) */}
        {publicLessons.length > 0 && (
          <div>
            {publicLessons.map((lesson) => (
              <div
                key={lesson.ownerId + ':' + lesson.id}
                style={{
                  background: 'var(--surface)',
                  border: '1px solid var(--border)',
                  borderRadius: '8px',
                  padding: '10px',
                  marginBottom: '8px',
                  cursor: 'pointer',
                  transition: 'background 0.15s',
                }}
                onClick={() => handleSelect(lesson)}
              >
                <span style={{ marginRight: '6px' }}>🌐</span>
                <strong>{lesson.name}</strong>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                  {lesson.items?.length || 0} <span style={{ color: 'var(--text-muted)' }}>từ</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Widget bài chia sẻ cho tôi (👤) */}
        {sharedLessons.length > 0 && (
          <div style={{ marginTop: '8px' }}>
            <strong style={{ fontSize: '0.7rem', color: 'var(--primary)', marginBottom: '4px' }}>
              Chia sẻ với tôi
            </strong>
            {sharedLessons.map((lesson) => (
              <div
                key={lesson.ownerId + ':' + lesson.id}
                style={{
                  background: 'var(--surface)',
                  border: '1px solid var(--border)',
                  borderRadius: '8px',
                  padding: '10px',
                  marginBottom: '8px',
                  cursor: 'pointer',
                  transition: 'background 0.15s',
                }}
                onClick={() => handleSelect(lesson)}
              >
                <span style={{ marginRight: '6px' }}>👤</span>
                <strong>{lesson.name}</strong>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                  {lesson.items?.length || 0} <span style={{ color: 'var(--text-muted)' }}>từ</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* --- PHẦN 2: BÀI HỌC CỦA TÔI --- */}
      {ownLessons.length > 0 && (
        <div>
          <strong style={{ fontSize: '0.85rem', color: 'var(--primary)' }}>Bài học của tôi</strong>
          <select
            style={{
              width: '100%',
              padding: '8px',
              border: '1px solid var(--border)',
              borderRadius: '6px',
              background: 'var(--surface)',
              color: 'var(--text)',
              fontSize: '0.82rem',
              marginTop: '4px',
            }}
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
                  handleSelect(lesson);
                  setActiveKey(lesson.ownerId + ':' + lesson.id);
                }
              }
            }}
          >
            <option value="none">--- Chọn bài ---</option>
            {ownLessons.map((lesson) => (
              <option
                key={lesson.ownerId + ':' + lesson.id}
                value={lesson.ownerId + ':' + lesson.id}
              >
                {lesson.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {ownLessons.length === 0 && (
        <p style={{ margin: '8px 0', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
          Chưa có bài học
        </p>
      )}
    </div>
  );
};