import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AuthUser,
  FolderOrderInput,
  Lesson,
  LessonFolder,
  LessonRef,
  ReadingPassage,
} from '../types';
import {
  folderNameByRef,
  lessonRefKey,
  refOf,
} from '../utils/folderHelpers';
import { MyLessonWidget } from './MyLessonsView';
import { AppButton } from '../ui/AppButton';
import { AppDialog } from '../ui/AppDialog';
import { PageHeader } from './PageHeader';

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
  /** Lưu thứ tự mới (kéo thả / nút ↑↓ / sắp xếp theo ngày tạo). */
  onReorder?: (input: FolderOrderInput) => Promise<void> | void;
}

type DragGroup = 'lessons' | 'passages';

interface DragState {
  group: DragGroup;
  index: number;
}

function formatPassageDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function passageCreatedMs(passage: ReadingPassage): number {
  const ms = Date.parse(passage.createdAt || '');
  return Number.isFinite(ms) ? ms : 0;
}

function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) {
    return list;
  }
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

function sameLessonOrder(a: Lesson[], b: Lesson[]): boolean {
  if (a.length !== b.length) return false;
  return a.every(
    (lesson, index) =>
      lessonRefKey(lesson.ownerId, lesson.id) === lessonRefKey(b[index].ownerId, b[index].id)
  );
}

function samePassageOrder(a: ReadingPassage[], b: ReadingPassage[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((passage, index) => passage.id === b[index].id);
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
    <AppDialog
      open={isOpen}
      onClose={handleClose}
      width={620}
      role="dialog"
      labelledBy="lesson-picker-title"
    >
        <div className="modal-header">
          <div>
            <h2
              id="lesson-picker-title"
              style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}
            >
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
    </AppDialog>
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
  onReorder,
}) => {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [orderedLessons, setOrderedLessons] = useState<Lesson[]>(lessons);
  const [orderedPassages, setOrderedPassages] = useState<ReadingPassage[]>(passages);
  const [reordering, setReordering] = useState(false);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [dropTarget, setDropTarget] = useState<DragState | null>(null);
  const dragBlockedRef = useRef(false);
  const totalItems = lessons.length + passages.length;

  // Đồng bộ lại thứ tự local khi API trả về danh sách folder mới.
  useEffect(() => {
    setOrderedLessons(lessons);
  }, [lessons]);
  useEffect(() => {
    setOrderedPassages(passages);
  }, [passages]);
  useEffect(() => {
    setDragState(null);
    setDropTarget(null);
  }, [folder.id]);

  const canReorder = Boolean(onReorder);
  const lessonsReorderable = canReorder && orderedLessons.length > 1;
  const passagesReorderable = canReorder && orderedPassages.length > 1;

  const handleAdd = (refs: LessonRef[]) => {
    onAddLessons(refs);
    setPickerOpen(false);
  };

  const commitLessonOrder = async (next: Lesson[]) => {
    if (!onReorder || reordering) return;
    const previous = orderedLessons;
    if (sameLessonOrder(previous, next)) return;
    setOrderedLessons(next);
    setReordering(true);
    try {
      await onReorder({ items: next.map(refOf) });
    } catch {
      setOrderedLessons(previous);
    } finally {
      setReordering(false);
    }
  };

  const commitPassageOrder = async (next: ReadingPassage[]) => {
    if (!onReorder || reordering) return;
    const previous = orderedPassages;
    if (samePassageOrder(previous, next)) return;
    setOrderedPassages(next);
    setReordering(true);
    try {
      await onReorder({ passageIds: next.map((passage) => passage.id) });
    } catch {
      setOrderedPassages(previous);
    } finally {
      setReordering(false);
    }
  };

  const handleSortByCreatedAt = async () => {
    if (!onReorder || reordering) return;
    const previousLessons = orderedLessons;
    const previousPassages = orderedPassages;
    const sortedLessons = [...orderedLessons].sort(
      (a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)
    );
    const sortedPassages = [...orderedPassages].sort(
      (a, b) => passageCreatedMs(b) - passageCreatedMs(a)
    );
    if (
      sameLessonOrder(previousLessons, sortedLessons) &&
      samePassageOrder(previousPassages, sortedPassages)
    ) {
      return;
    }
    const input: FolderOrderInput = {};
    if (sortedLessons.length > 0) input.items = sortedLessons.map(refOf);
    if (sortedPassages.length > 0) input.passageIds = sortedPassages.map((passage) => passage.id);
    setOrderedLessons(sortedLessons);
    setOrderedPassages(sortedPassages);
    setReordering(true);
    try {
      await onReorder(input);
    } catch {
      setOrderedLessons(previousLessons);
      setOrderedPassages(previousPassages);
    } finally {
      setReordering(false);
    }
  };

  const handleDragStart = (
    event: React.DragEvent<HTMLDivElement>,
    group: DragGroup,
    index: number
  ) => {
    if (!canReorder || reordering || dragBlockedRef.current) {
      event.preventDefault();
      return;
    }
    setDragState({ group, index });
    setDropTarget({ group, index });
    event.dataTransfer.effectAllowed = 'move';
    try {
      event.dataTransfer.setData('text/plain', `${group}:${index}`);
    } catch {
      // Một số trình duyệt chặn setData trong sự kiện giả lập — bỏ qua.
    }
  };

  const handleDragOver = (
    event: React.DragEvent<HTMLDivElement>,
    group: DragGroup,
    index: number
  ) => {
    if (!dragState || dragState.group !== group || dragState.index === index) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (!dropTarget || dropTarget.group !== group || dropTarget.index !== index) {
      setDropTarget({ group, index });
    }
  };

  const handleDragLeave = (
    event: React.DragEvent<HTMLDivElement>,
    group: DragGroup,
    index: number
  ) => {
    const related = event.relatedTarget as Node | null;
    if (related && event.currentTarget.contains(related)) return;
    setDropTarget((prev) =>
      prev && prev.group === group && prev.index === index ? null : prev
    );
  };

  const handleDragEnd = () => {
    dragBlockedRef.current = false;
    setDragState(null);
    setDropTarget(null);
  };

  // Ghi nhớ lần bấm chuột bắt đầu từ nhóm nút công cụ (↑/↓/✕) để không
  // vô tình kéo thả widget khi thao tác trên nút.
  const handleItemMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as Element | null;
    dragBlockedRef.current = Boolean(target?.closest?.('.folder-lesson-tools'));
  };

  const handleItemMouseUp = () => {
    dragBlockedRef.current = false;
  };

  const handleDrop = (
    event: React.DragEvent<HTMLDivElement>,
    group: DragGroup,
    index: number
  ) => {
    if (!dragState || dragState.group !== group) return;
    event.preventDefault();
    const from = dragState.index;
    setDragState(null);
    setDropTarget(null);
    if (from === index) return;
    if (group === 'lessons') {
      void commitLessonOrder(moveItem(orderedLessons, from, index));
    } else {
      void commitPassageOrder(moveItem(orderedPassages, from, index));
    }
  };

  const renderTools = (
    name: string,
    index: number,
    total: number,
    onMoveUp: () => void,
    onMoveDown: () => void,
    onRemove: (() => void) | null
  ) => (
    <div className="folder-lesson-tools">
      {total > 1 && (
        <span className="folder-lesson-grip" aria-hidden="true" title="Kéo thả để sắp xếp">
          ⠿
        </span>
      )}
      {total > 1 && (
        <>
          <button
            type="button"
            className="folder-lesson-tool"
            title="Đưa lên trước"
            aria-label={`Đưa "${name}" lên trước`}
            disabled={reordering || index === 0}
            onClick={onMoveUp}
          >
            ↑
          </button>
          <button
            type="button"
            className="folder-lesson-tool"
            title="Đưa xuống sau"
            aria-label={`Đưa "${name}" xuống sau`}
            disabled={reordering || index === total - 1}
            onClick={onMoveDown}
          >
            ↓
          </button>
        </>
      )}
      {onRemove && (
        <button
          type="button"
          className="folder-lesson-tool danger"
          title="Bỏ khỏi folder"
          aria-label={`Bỏ "${name}" khỏi folder`}
          onClick={onRemove}
        >
          ✕
        </button>
      )}
    </div>
  );

  return (
    <div className="my-lessons-view">
      <div className="folder-detail-head">
        <PageHeader
          className="folder-detail-title-row"
          title={
            <>
              <span aria-hidden="true">📁</span> {folder.name}
            </>
          }
          subtitle={
            totalItems > 0
              ? `${totalItems} bài học trong folder`
              : 'Folder chưa có bài học nào'
          }
          actions={
            <div className="my-lessons-actions">
              <AppButton type="button" className="btn btn-primary" onClick={onCreateLesson}>
                ➕ Tạo bài
              </AppButton>
              <AppButton type="button" className="btn" onClick={() => setPickerOpen(true)}>
                📥 Thêm bài
              </AppButton>
              {canReorder && totalItems > 1 && (
                <AppButton
                  type="button"
                  className="btn"
                  onClick={() => void handleSortByCreatedAt()}
                  disabled={reordering}
                  title="Sắp xếp lại theo ngày tạo (mới nhất trước)"
                >
                  ↕️ Sắp xếp theo ngày tạo
                </AppButton>
              )}
              <AppButton type="button" className="btn" onClick={onRename}>
                ✏️ Đổi tên
              </AppButton>
              <AppButton type="button" className="btn btn-danger" onClick={onDelete}>
                🗑️ Xóa folder
              </AppButton>
            </div>
          }
        />
      </div>

      {totalItems > 0 ? (
        <>
          {canReorder && totalItems > 1 && (
            <p className="folder-order-hint">
              Kéo thả hoặc bấm ↑/↓ trên mỗi mục để sắp xếp thứ tự hiển thị.
            </p>
          )}
          <div className="my-lesson-widget-grid">
            {orderedLessons.map((lesson, index) => {
              const isOwn = Boolean(user && lesson.ownerId === user.id);
              const ownerName = isOwn
                ? user?.username || 'Bạn'
                : lesson.authorName || 'Người dùng khác';
              const key = `${lesson.ownerId || 'unknown'}:${lesson.id}`;
              const isDragging =
                dragState?.group === 'lessons' && dragState.index === index;
              const isDropTarget =
                dropTarget?.group === 'lessons' &&
                dropTarget.index === index &&
                !(dragState?.group === 'lessons' && dragState.index === index);
              return (
                <div
                  className={`folder-lesson-item${isDragging ? ' is-dragging' : ''}${
                    isDropTarget ? ' is-drop-target' : ''
                  }`}
                  key={key}
                  draggable={lessonsReorderable && !reordering}
                  onMouseDown={handleItemMouseDown}
                  onMouseUp={handleItemMouseUp}
                  onDragStart={(event) => handleDragStart(event, 'lessons', index)}
                  onDragOver={(event) => handleDragOver(event, 'lessons', index)}
                  onDragLeave={(event) => handleDragLeave(event, 'lessons', index)}
                  onDrop={(event) => handleDrop(event, 'lessons', index)}
                  onDragEnd={handleDragEnd}
                >
                  <MyLessonWidget lesson={lesson} ownerName={ownerName} onOpen={onOpenLesson} />
                  {renderTools(
                    lesson.name,
                    index,
                    orderedLessons.length,
                    () =>
                      void commitLessonOrder(
                        moveItem(orderedLessons, index, index - 1)
                      ),
                    () =>
                      void commitLessonOrder(
                        moveItem(orderedLessons, index, index + 1)
                      ),
                    () => onRemoveLesson(refOf(lesson))
                  )}
                </div>
              );
            })}
            {orderedPassages.map((passage, index) => {
              const isOwn = Boolean(user && passage.userId === user.id);
              const ownerName = isOwn
                ? user?.username || 'Bạn'
                : passage.authorName || 'Người dùng khác';
              const isDragging =
                dragState?.group === 'passages' && dragState.index === index;
              const isDropTarget =
                dropTarget?.group === 'passages' &&
                dropTarget.index === index &&
                !(dragState?.group === 'passages' && dragState.index === index);
              return (
                <div
                  className={`folder-lesson-item${isDragging ? ' is-dragging' : ''}${
                    isDropTarget ? ' is-drop-target' : ''
                  }`}
                  key={`passage:${passage.id}`}
                  draggable={passagesReorderable && !reordering}
                  onMouseDown={handleItemMouseDown}
                  onMouseUp={handleItemMouseUp}
                  onDragStart={(event) => handleDragStart(event, 'passages', index)}
                  onDragOver={(event) => handleDragOver(event, 'passages', index)}
                  onDragLeave={(event) => handleDragLeave(event, 'passages', index)}
                  onDrop={(event) => handleDrop(event, 'passages', index)}
                  onDragEnd={handleDragEnd}
                >
                  <PassageWidget
                    passage={passage}
                    ownerName={ownerName}
                    onOpen={(item) => onOpenPassage?.(item)}
                  />
                  {renderTools(
                    passage.title || passage.titleMeaning || 'Đoạn văn luyện đọc',
                    index,
                    orderedPassages.length,
                    () =>
                      void commitPassageOrder(
                        moveItem(orderedPassages, index, index - 1)
                      ),
                    () =>
                      void commitPassageOrder(
                        moveItem(orderedPassages, index, index + 1)
                      ),
                    onRemovePassage ? () => onRemovePassage(passage.id) : null
                  )}
                </div>
              );
            })}
          </div>
        </>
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
