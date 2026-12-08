import React, { useMemo, useState } from 'react';
import { AuthUser, Lesson, LessonFolder, LessonRef } from '../types';
import {
  folderNameByRef,
  lessonRefKey,
  refOf,
} from '../utils/folderHelpers';
import { MyLessonWidget } from './MyLessonsView';
import { AppButton } from '../ui/AppButton';

interface FolderDetailViewProps {
  user: AuthUser | null;
  folder: LessonFolder;
  /** Các bài đang nằm trong folder (đã bỏ qua bài bị xóa / hết chia sẻ). */
  lessons: Lesson[];
  /** Toàn bộ bài có thể thêm: bài của mình + bài được chia sẻ. */
  availableLessons: Lesson[];
  folders: LessonFolder[];
  onOpenLesson: (lesson: Lesson) => void;
  onCreateLesson: () => void;
  onRename: () => void;
  onDelete: () => void;
  onAddLessons: (refs: LessonRef[]) => void;
  onRemoveLesson: (ref: LessonRef) => void;
}

interface LessonPickerProps {
  isOpen: boolean;
  folder: LessonFolder;
  availableLessons: Lesson[];
  folders: LessonFolder[];
  onClose: () => void;
  onSubmit: (refs: LessonRef[]) => void;
}

/** Chọn các bài đã có để thêm vào folder; bài ở folder khác sẽ được di chuyển. */
const LessonPicker: React.FC<LessonPickerProps> = ({
  isOpen,
  folder,
  availableLessons,
  folders,
  onClose,
  onSubmit,
}) => {
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());

  const entries = useMemo(() => {
    const inFolder = new Set(folder.items.map((item) => lessonRefKey(item.ownerId, item.lessonId)));
    const folderNames = folderNameByRef(folders);
    return availableLessons
      .map((lesson) => {
        const key = lessonRefKey(lesson.ownerId, lesson.id);
        return { lesson, key, currentFolder: folderNames.get(key) || '' };
      })
      .filter((entry) => !inFolder.has(entry.key));
  }, [availableLessons, folder.items, folders]);

  if (!isOpen) return null;

  const toggle = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleSubmit = () => {
    const refs = entries
      .filter((entry) => selectedKeys.has(entry.key))
      .map((entry) => refOf(entry.lesson));
    if (refs.length === 0) return;
    onSubmit(refs);
    setSelectedKeys(new Set());
  };

  const handleClose = () => {
    setSelectedKeys(new Set());
    onClose();
  };

  return (
    <div className="modal-backdrop open" onClick={handleClose}>
      <div
        className="modal-dialog"
        role="dialog"
        aria-modal="true"
        style={{ maxWidth: 620 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h2 style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}>
              ➕ Thêm bài học vào “{folder.name}”
            </h2>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              Chọn bài của bạn hoặc bài được chia sẻ. Bài đang ở folder khác sẽ được
              chuyển sang folder này.
            </p>
          </div>
          <button className="modal-close-btn" onClick={handleClose} aria-label="Đóng" type="button">
            ✕
          </button>
        </div>

        <div className="modal-body">
          <div className="lesson-selector-list">
            {entries.length === 0 ? (
              <p className="empty-hint">Không còn bài học nào để thêm vào folder này.</p>
            ) : (
              entries.map(({ lesson, key, currentFolder }) => {
                const checked = selectedKeys.has(key);
                return (
                  <label
                    key={key}
                    className={`lesson-selector-item ${checked ? 'selected' : ''}`}
                  >
                    <input type="checkbox" checked={checked} onChange={() => toggle(key)} />
                    <span className="lesson-selector-name">
                      {lesson.name}
                      <span className="lesson-selector-sub">
                        {lesson.kind === 'dialogue'
                          ? `${lesson.dialogue?.turns.length ?? 0} lượt hội thoại`
                          : `${lesson.items.length} từ`}
                        {currentFolder ? ` • đang ở folder “${currentFolder}”` : ''}
                      </span>
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </div>

        <div className="modal-footer">
          <AppButton className="btn" onClick={handleClose} type="button">
            Hủy
          </AppButton>
          <AppButton
            className="btn btn-primary"
            onClick={handleSubmit}
            disabled={selectedKeys.size === 0}
            type="button"
          >
            {selectedKeys.size > 0 ? `Thêm ${selectedKeys.size} bài` : 'Chọn bài để thêm'}
          </AppButton>
        </div>
      </div>
    </div>
  );
};

/** Màn hình chi tiết một folder: danh sách bài, thêm/chuyển bài, đổi tên, xóa. */
export const FolderDetailView: React.FC<FolderDetailViewProps> = ({
  user,
  folder,
  lessons,
  availableLessons,
  folders,
  onOpenLesson,
  onCreateLesson,
  onRename,
  onDelete,
  onAddLessons,
  onRemoveLesson,
}) => {
  const [pickerOpen, setPickerOpen] = useState(false);

  const handleAdd = (refs: LessonRef[]) => {
    onAddLessons(refs);
    setPickerOpen(false);
  };

  return (
    <div className="my-lessons-view">
      <div className="folder-detail-head">
        <div className="folder-detail-title-row">
          <div>
            <h1>
              <span aria-hidden="true">📁</span> {folder.name}
            </h1>
            <p className="subtitle">
              {lessons.length > 0
                ? `${lessons.length} bài học trong folder`
                : 'Folder chưa có bài học nào'}
            </p>
          </div>
          <div className="my-lessons-actions">
            <AppButton type="button" className="btn btn-primary" onClick={onCreateLesson}>
              ➕ Tạo bài học
            </AppButton>
            <AppButton type="button" className="btn" onClick={() => setPickerOpen(true)}>
              📥 Thêm bài đã có
            </AppButton>
            <AppButton type="button" className="btn" onClick={onRename}>
              ✏️ Đổi tên
            </AppButton>
            <AppButton type="button" className="btn btn-danger" onClick={onDelete}>
              🗑️ Xóa folder
            </AppButton>
          </div>
        </div>
      </div>

      {lessons.length > 0 ? (
        <div className="my-lesson-widget-grid">
          {lessons.map((lesson) => {
            const isOwn = Boolean(user && lesson.ownerId === user.id);
            const ownerName = isOwn
              ? user?.username || 'Bạn'
              : lesson.authorName || 'Người dùng khác';
            return (
              <div
                className="folder-lesson-item"
                key={`${lesson.ownerId || 'unknown'}:${lesson.id}`}
              >
                <MyLessonWidget lesson={lesson} ownerName={ownerName} onOpen={onOpenLesson} />
                <button
                  type="button"
                  className="folder-lesson-remove"
                  title="Bỏ bài khỏi folder"
                  onClick={() => onRemoveLesson(refOf(lesson))}
                >
                  ✕
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="empty-state-card">
          <h2 style={{ color: 'var(--primary)', marginBottom: 8 }}>Folder đang trống</h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
            Tạo bài học mới hoặc thêm các bài đã có (kể cả bài được chia sẻ) vào folder này.
          </p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
            <AppButton className="btn btn-primary" onClick={onCreateLesson}>
              ➕ Tạo bài học
            </AppButton>
            <AppButton className="btn" onClick={() => setPickerOpen(true)}>
              📥 Thêm bài đã có
            </AppButton>
          </div>
        </div>
      )}

      <LessonPicker
        isOpen={pickerOpen}
        folder={folder}
        availableLessons={availableLessons}
        folders={folders}
        onClose={() => setPickerOpen(false)}
        onSubmit={handleAdd}
      />
    </div>
  );
};
