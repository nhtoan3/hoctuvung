import React, { useMemo, useState } from 'react';
import { AuthUser, Lesson, LessonFolder, LessonRef, ReadingPassage } from '../types';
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
  /** Các đoạn văn đang nằm trong folder (đã bỏ qua đoạn đã xóa / hết quyền xem). */
  passages?: ReadingPassage[];
  /** Toàn bộ bài có thể thêm: bài của mình + bài được chia sẻ. */
  availableLessons: Lesson[];
  folders: LessonFolder[];
  onOpenLesson: (lesson: Lesson) => void;
  onOpenPassage?: (passage: ReadingPassage) => void;
  onCreateLesson: () => void;
  onRename: () => void;
  onDelete: () => void;
  onAddLessons: (refs: LessonRef[]) => void;
  onRemoveLesson: (ref: LessonRef) => void;
  onRemovePassage?: (passageId: string) => void;
}

function formatPassageDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Widget một đoạn văn luyện đọc trong folder: tiêu đề AI, số câu, vài câu mẫu. */
const PassageWidget: React.FC<{
  passage: ReadingPassage;
  ownerName: string;
  onOpen: (passage: ReadingPassage) => void;
}> = ({ passage, ownerName, onOpen }) => {
  const samples = passage.sentences.slice(0, 2);
  return (
    <button
      type="button"
      className="my-lesson-widget"
      onClick={() => onOpen(passage)}
      title={`Mở đoạn văn "${passage.title || 'Đoạn văn luyện đọc'}"`}
    >
      <span className="my-lesson-widget-head">
        <span className="lesson-widget-icon" aria-hidden="true">
          📖
        </span>
        <span className="my-lesson-widget-heading">
          <span className="lesson-widget-title">
            {passage.title || passage.titleMeaning || 'Đoạn văn luyện đọc'}
          </span>
          <span className="lesson-widget-meta">
            <strong>{passage.sentences.length}</strong> câu • Đoạn văn luyện đọc
            {passage.isPublic ? ' • Công khai' : ''}
          </span>
        </span>
        <span className="lesson-widget-arrow" aria-hidden="true">
          ›
        </span>
      </span>

      <span className="my-lesson-widget-author">
        <span aria-hidden="true">👤</span> Người tạo: {ownerName}
        {passage.createdAt ? ` • ${formatPassageDate(passage.createdAt)}` : ''}
      </span>

      {samples.length > 0 ? (
        <span className="my-lesson-samples">
          {samples.map((sentence, index) => (
            <span className="my-lesson-sample" key={index}>
              <strong>{sentence.hanzi}</strong>
              {sentence.pinyin && <em>{sentence.pinyin}</em>}
              {sentence.meaning && <span>{sentence.meaning}</span>}
            </span>
          ))}
          {passage.sentences.length > samples.length && (
            <span className="my-lesson-sample-more">
              +{passage.sentences.length - samples.length}
            </span>
          )}
        </span>
      ) : (
        <span className="my-lesson-empty">Đoạn văn chưa có câu nào</span>
      )}
    </button>
  );
};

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
              ➕ Thêm bài vào “{folder.name}”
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
                        {lesson.kind === 'note'
                          ? 'Ngữ pháp'
                          : lesson.kind === 'dialogue'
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
            {selectedKeys.size > 0 ? `Thêm (${selectedKeys.size})` : 'Chọn bài'}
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
  passages = [],
  availableLessons,
  folders,
  onOpenLesson,
  onOpenPassage,
  onCreateLesson,
  onRename,
  onDelete,
  onAddLessons,
  onRemoveLesson,
  onRemovePassage,
}) => {
  const [pickerOpen, setPickerOpen] = useState(false);
  const totalItems = lessons.length + passages.length;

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
              {totalItems > 0
                ? `${totalItems} bài học trong folder`
                : 'Folder chưa có bài học nào'}
            </p>
          </div>
          <div className="my-lessons-actions">
            <AppButton type="button" className="btn btn-primary" onClick={onCreateLesson}>
              ➕ Tạo bài
            </AppButton>
            <AppButton type="button" className="btn" onClick={() => setPickerOpen(true)}>
              📥 Thêm bài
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

      {totalItems > 0 ? (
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
          {passages.map((passage) => {
            const isOwn = Boolean(user && passage.userId === user.id);
            const ownerName = isOwn
              ? user?.username || 'Bạn'
              : passage.authorName || 'Người dùng khác';
            return (
              <div className="folder-lesson-item" key={`passage:${passage.id}`}>
                <PassageWidget
                  passage={passage}
                  ownerName={ownerName}
                  onOpen={(item) => onOpenPassage?.(item)}
                />
                {onRemovePassage && (
                  <button
                    type="button"
                    className="folder-lesson-remove"
                    title="Bỏ đoạn văn khỏi folder"
                    onClick={() => onRemovePassage(passage.id)}
                  >
                    ✕
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="empty-state-card">
          <h2 style={{ color: 'var(--primary)', marginBottom: 8 }}>Folder trống</h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
            Tạo bài học mới hoặc thêm các bài đã có (kể cả bài được chia sẻ) vào folder này.
          </p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
            <AppButton className="btn btn-primary" onClick={onCreateLesson}>
              ➕ Tạo bài
            </AppButton>
            <AppButton className="btn" onClick={() => setPickerOpen(true)}>
              📥 Thêm bài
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
