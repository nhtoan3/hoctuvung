import React from 'react';
import { AuthUser, Lesson } from '../types';

interface MyLessonsViewProps {
  user: AuthUser | null;
  lessons: Lesson[];
  onOpenLesson: (lesson: Lesson) => void;
  onCreateLesson: () => void;
  onImportBackup: () => void;
  onExportBackup: () => void;
  onSignIn: () => void;
}

interface MyLessonWidgetProps {
  lesson: Lesson;
  ownerName: string;
  onOpen: (lesson: Lesson) => void;
}

/** Một widget bài học của tôi: tên bài, người tạo, số từ và vài từ mẫu. */
const MyLessonWidget: React.FC<MyLessonWidgetProps> = ({ lesson, ownerName, onOpen }) => {
  const items = lesson.items || [];
  // Hiển thị tối đa 2 từ bất kỳ để người dùng nhận ra nội dung bài.
  const samples = items.slice(0, 2);
  const shareNote = lesson.isPublic
    ? 'Công khai'
    : (lesson.sharedWith?.length ?? 0) > 0
      ? `Chia sẻ ${lesson.sharedWith?.length}`
      : '';

  return (
    <button
      type="button"
      className="my-lesson-widget"
      onClick={() => onOpen(lesson)}
      title={`Mở bài "${lesson.name}"`}
    >
      <span className="my-lesson-widget-head">
        <span className="lesson-widget-icon" aria-hidden="true">
          📖
        </span>
        <span className="my-lesson-widget-heading">
          <span className="lesson-widget-title">{lesson.name}</span>
          <span className="lesson-widget-meta">
            <strong>{items.length}</strong> từ vựng
            {shareNote && <span className="my-lesson-share-note"> • {shareNote}</span>}
          </span>
        </span>
        <span className="lesson-widget-arrow" aria-hidden="true">
          ›
        </span>
      </span>

      <span className="my-lesson-widget-author">
        <span aria-hidden="true">👤</span> Người tạo: {ownerName}
      </span>

      {samples.length > 0 ? (
        <span className="my-lesson-samples">
          {samples.map((item) => (
            <span className="my-lesson-sample" key={item.id}>
              <strong>{item.hanzi}</strong>
              {item.pinyin && <em>{item.pinyin}</em>}
              {item.meaning && <span>{item.meaning}</span>}
            </span>
          ))}
          {items.length > samples.length && (
            <span className="my-lesson-sample-more">+{items.length - samples.length}</span>
          )}
        </span>
      ) : (
        <span className="my-lesson-empty">Chưa có từ vựng nào</span>
      )}
    </button>
  );
};

/**
 * Màn hình "Bài học của tôi": liệt kê toàn bộ bài dưới dạng widget.
 * Bấm vào một widget mới mở màn hình chi tiết của bài đó.
 */
export const MyLessonsView: React.FC<MyLessonsViewProps> = ({
  user,
  lessons,
  onOpenLesson,
  onCreateLesson,
  onImportBackup,
  onExportBackup,
  onSignIn,
}) => {
  if (!user) {
    return (
      <div className="empty-state-card">
        <h2 style={{ color: 'var(--primary)', marginBottom: 8 }}>Bạn chưa đăng nhập</h2>
        <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
          Đăng nhập để tạo và quản lý bài học riêng của bạn.
        </p>
        <button className="btn btn-primary" onClick={onSignIn}>
          👤 Đăng nhập
        </button>
      </div>
    );
  }

  const ownerName = user.username || 'Bạn';

  return (
    <div className="my-lessons-view">
      <div className="home-hero">
        <div>
          <h1>📚 Bài học của tôi</h1>
          <p className="subtitle">
            {lessons.length > 0
              ? `Bạn có ${lessons.length} bài học. Bấm vào một bài để xem chi tiết.`
              : 'Chưa có bài học nào. Tạo bài mới hoặc nhập từ Excel / Word / file backup.'}
          </p>
        </div>
        <div className="my-lessons-actions">
          <button type="button" className="btn btn-primary" onClick={onCreateLesson}>
            ➕ Tạo bài mới
          </button>
          <button type="button" className="btn" onClick={onExportBackup}>
            💾 Xuất Backup
          </button>
          <button type="button" className="btn" onClick={onImportBackup}>
            📂 Nhập Backup
          </button>
        </div>
      </div>

      {lessons.length > 0 ? (
        <div className="my-lesson-widget-grid">
          {lessons.map((lesson) => (
            <MyLessonWidget
              key={`${lesson.ownerId || 'unknown'}:${lesson.id}`}
              lesson={lesson}
              ownerName={ownerName}
              onOpen={onOpenLesson}
            />
          ))}
        </div>
      ) : (
        <div className="empty-state-card">
          <h2 style={{ color: 'var(--primary)', marginBottom: 8 }}>Bạn chưa có bài học nào</h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
            Bắt đầu bằng cách tạo bài học mới hoặc nhập từ file backup.
          </p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button className="btn btn-primary" onClick={onCreateLesson}>
              ➕ Tạo bài học
            </button>
            <button className="btn" onClick={onImportBackup}>
              📂 Nhập Backup
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
