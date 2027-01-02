import React, { useEffect, useRef, useState } from 'react';
import { AuthUser, Lesson, LessonFolder, ReadingPassage } from '../types';
import {
  buildLessonMap,
  buildPassageMap,
  lessonRefKey,
  resolveFolderLessons,
  resolveFolderPassages,
} from '../utils/folderHelpers';
import { AppButton } from '../ui/AppButton';
import { AppDialog } from '../ui/AppDialog';
import { AppTextField } from '../ui/AppTextField';
import { PageHeader } from './PageHeader';

const LESSON_DRAG_MIME = 'application/x-tuvung-lesson';

interface MyLessonsViewProps {
  user: AuthUser | null;
  folders: LessonFolder[];
  /** Toàn bộ bài user có thể dùng: bài của mình + bài được chia sẻ. */
  availableLessons: Lesson[];
  /** Bài của mình chưa nằm trong folder nào. */
  uncategorizedLessons: Lesson[];
  foldersError?: string;
  onOpenFolder: (folder: LessonFolder) => void;
  onOpenLesson: (lesson: Lesson) => void;
  onCreateFolder: () => void;
  onMoveLessonToFolder?: (lesson: Lesson, folderId: string) => Promise<void>;
  onCreateAndMoveLessonToFolder?: (lesson: Lesson, folderName: string) => Promise<void>;
  onGoQuiz?: () => void;
  onSignIn: () => void;
  /**
   * Đoạn văn của tôi + được chia sẻ với tôi: chỉ dùng để FolderWidget đếm
   * đoạn trong folder và hiện tên mẫu. Không còn lưới đoạn văn riêng ở màn
   * hình này — xem đoạn trong folder/tìm kiếm/link trực tiếp.
   */
  readingPassages?: ReadingPassage[];
}

interface MyLessonWidgetProps {
  lesson: Lesson;
  ownerName: string;
  onOpen: (lesson: Lesson) => void;
  onMoveToFolder?: (lesson: Lesson) => void;
  draggable?: boolean;
  isDragging?: boolean;
  moving?: boolean;
  onDragStart?: (e: React.DragEvent<HTMLDivElement>, lesson: Lesson) => void;
  onDragEnd?: (e: React.DragEvent<HTMLDivElement>) => void;
}

/** Một widget bài học: tên bài, người tạo, số từ và vài từ mẫu. */
export const MyLessonWidget: React.FC<MyLessonWidgetProps> = ({
  lesson,
  ownerName,
  onOpen,
  onMoveToFolder,
  draggable = false,
  isDragging = false,
  moving = false,
  onDragStart,
  onDragEnd,
}) => {
  const items = lesson.items || [];
  const isDialogue = lesson.kind === 'dialogue';
  const isNote = lesson.kind === 'note';
  const turns = lesson.dialogue?.turns || [];
  const dialogueSamples = turns.slice(0, 2);
  // Hiển thị tối đa 2 từ bất kỳ để người dùng nhận ra nội dung bài.
  const samples = items.slice(0, 2);
  const noteExcerpt = (lesson.noteText || '').trim().slice(0, 240);
  const shareNote = lesson.isPublic
    ? 'Công khai'
    : (lesson.sharedWith?.length ?? 0) > 0
      ? `Chia sẻ ${lesson.sharedWith?.length}`
      : '';

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpen(lesson);
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      className={`my-lesson-widget${isDragging ? ' is-dragging' : ''}${moving ? ' is-moving' : ''}`}
      onClick={() => onOpen(lesson)}
      onKeyDown={handleKeyDown}
      title={`Mở bài "${lesson.name}"`}
      draggable={draggable && !moving}
      onDragStart={draggable && onDragStart ? (e) => onDragStart(e, lesson) : undefined}
      onDragEnd={draggable && onDragEnd ? onDragEnd : undefined}
    >
      <span className="my-lesson-widget-head">
        <span className="lesson-widget-icon" aria-hidden="true">
          {isNote ? '📝' : isDialogue ? '💬' : '📖'}
        </span>
        <span className="my-lesson-widget-heading">
          <span className="lesson-widget-title">{lesson.name}</span>
          <span className="lesson-widget-meta">
            {isNote ? (
              <>
                <strong>Ngữ pháp</strong> • trình soạn thảo lý thuyết
              </>
            ) : isDialogue ? (
              <>
                <strong>{turns.length}</strong> lượt hội thoại
              </>
            ) : (
              <>
                <strong>{items.length}</strong> từ vựng
              </>
            )}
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

      {isNote ? (
        noteExcerpt ? (
          <span className="my-lesson-samples">
            <span className="my-lesson-sample my-lesson-note-sample">{noteExcerpt}</span>
          </span>
        ) : (
          <span className="my-lesson-empty">Chưa có nội dung ngữ pháp</span>
        )
      ) : isDialogue ? (
        dialogueSamples.length > 0 ? (
          <span className="my-lesson-samples">
            {dialogueSamples.map((turn) => (
              <span className="my-lesson-sample" key={turn.id}>
                <strong>{turn.hanzi}</strong>
                {turn.pinyin && <em>{turn.pinyin}</em>}
                {turn.meaning && <span>{turn.meaning}</span>}
              </span>
            ))}
            {turns.length > dialogueSamples.length && (
              <span className="my-lesson-sample-more">+{turns.length - dialogueSamples.length}</span>
            )}
          </span>
        ) : (
          <span className="my-lesson-empty">Chưa có lượt hội thoại nào</span>
        )
      ) : samples.length > 0 ? (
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

      {onMoveToFolder && (
        <div className="my-lesson-widget-actions">
          <AppButton
            type="button"
            size="small"
            className="btn my-lesson-move-btn"
            disabled={moving}
            draggable={false}
            onClick={(e) => {
              e.stopPropagation();
              onMoveToFolder(lesson);
            }}
            onMouseDown={(e) => e.stopPropagation()}
            onDragStart={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
          >
            {moving ? '⏳ Đang chuyển…' : '📁 Chuyển vào folder'}
          </AppButton>
        </div>
      )}
    </div>
  );
};

interface FolderWidgetProps {
  folder: LessonFolder;
  lessons: Lesson[];
  passages?: ReadingPassage[];
  onOpen: (folder: LessonFolder) => void;
  isDropTarget?: boolean;
  onDragOver?: (e: React.DragEvent<HTMLButtonElement>, folder: LessonFolder) => void;
  onDragLeave?: (e: React.DragEvent<HTMLButtonElement>, folder: LessonFolder) => void;
  onDrop?: (e: React.DragEvent<HTMLButtonElement>, folder: LessonFolder) => void;
}

/** Widget folder: tên folder + số bài (kể cả đoạn văn) + vài tên mẫu. */
const FolderWidget: React.FC<FolderWidgetProps> = ({
  folder,
  lessons,
  passages = [],
  onOpen,
  isDropTarget = false,
  onDragOver,
  onDragLeave,
  onDrop,
}) => {
  const total = lessons.length + passages.length;
  const sampleNames = [
    ...lessons.slice(0, 2).map((lesson) => lesson.name),
    ...passages.slice(0, 2).map((passage) => passage.title || 'Đoạn văn luyện đọc'),
  ].slice(0, 2);
  return (
    <button
      type="button"
      className={`folder-widget${isDropTarget ? ' is-drop-target' : ''}`}
      onClick={() => onOpen(folder)}
      title={`Mở folder "${folder.name}"`}
      onDragOver={onDragOver ? (e) => onDragOver(e, folder) : undefined}
      onDragLeave={onDragLeave ? (e) => onDragLeave(e, folder) : undefined}
      onDrop={onDrop ? (e) => onDrop(e, folder) : undefined}
    >
      <span className="folder-widget-icon" aria-hidden="true">
        📁
      </span>
      <span className="folder-widget-body">
        <span className="folder-widget-title">{folder.name}</span>
        <span className="folder-widget-meta">
          <strong>{total}</strong> bài học
        </span>
        {isDropTarget ? (
          <span className="folder-widget-drop-hint">
            Thả để chuyển vào “{folder.name}”
          </span>
        ) : sampleNames.length > 0 ? (
          <span className="folder-widget-samples">
            {sampleNames.join(' • ')}
            {total > sampleNames.length ? ' …' : ''}
          </span>
        ) : (
          <span className="folder-widget-samples muted">Folder trống</span>
        )}
      </span>
      <span className="lesson-widget-arrow" aria-hidden="true">
        ›
      </span>
    </button>
  );
};

interface MoveToFolderDialogProps {
  lesson: Lesson | null;
  folders: LessonFolder[];
  lessonMap: Map<string, Lesson>;
  passageMap: Map<string, ReadingPassage>;
  onClose: () => void;
  onSelectFolder: (lesson: Lesson, folderId: string) => Promise<void>;
  onCreateAndMove?: (lesson: Lesson, folderName: string) => Promise<void>;
}

/** Hộp thoại chọn thư mục đích hoặc tạo nhanh thư mục mới cho bài chưa xếp folder. */
const MoveToFolderDialog: React.FC<MoveToFolderDialogProps> = ({
  lesson,
  folders,
  lessonMap,
  passageMap,
  onClose,
  onSelectFolder,
  onCreateAndMove,
}) => {
  const [newFolderName, setNewFolderName] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!lesson) return;
    setNewFolderName('');
    setShowCreateForm(folders.length === 0);
    setError('');
    setSubmitting(false);
  }, [lesson, folders.length]);

  useEffect(() => {
    if (!lesson || !showCreateForm) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
  }, [lesson, showCreateForm]);

  if (!lesson) return null;

  const handleClose = () => {
    if (submitting) return;
    onClose();
  };

  const handlePickFolder = async (folderId: string) => {
    if (submitting) return;
    setError('');
    setSubmitting(true);
    try {
      await onSelectFolder(lesson, folderId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không chuyển được bài vào folder.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !onCreateAndMove) return;
    const trimmed = newFolderName.trim();
    if (!trimmed) {
      setError('Tên folder không được để trống.');
      inputRef.current?.focus();
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await onCreateAndMove(lesson, trimmed);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tạo được folder mới.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppDialog open onClose={handleClose} width={460} role="dialog" labelledBy="move-folder-title">
      <div className="modal-header">
        <div>
          <h2
            id="move-folder-title"
            style={{ fontSize: '1.1rem', color: 'var(--primary)', fontWeight: 700 }}
          >
            📁 Di chuyển vào thư mục
          </h2>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            Chọn thư mục đích cho bài “{lesson.name}”.
          </p>
        </div>
        <button
          className="modal-close-btn"
          onClick={handleClose}
          title="Đóng"
          type="button"
          disabled={submitting}
        >
          ✕
        </button>
      </div>

      <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {folders.length > 0 ? (
          <div className="move-folder-list" role="list">
            {folders.map((folder) => {
              const total =
                resolveFolderLessons(folder, lessonMap).length +
                resolveFolderPassages(folder, passageMap).length;
              return (
                <button
                  key={folder.id}
                  type="button"
                  className="move-folder-option"
                  disabled={submitting}
                  onClick={() => void handlePickFolder(folder.id)}
                >
                  <span className="move-folder-option-icon" aria-hidden="true">
                    📁
                  </span>
                  <span className="move-folder-option-body">
                    <strong>{folder.name}</strong>
                    <span>{total} bài học</span>
                  </span>
                  <span className="lesson-widget-arrow" aria-hidden="true">
                    ›
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <p style={{ fontSize: '0.86rem', color: 'var(--text-muted)', margin: 0 }}>
            Bạn chưa có thư mục nào. Tạo nhanh một thư mục bên dưới để lưu bài học này.
          </p>
        )}

        {onCreateAndMove && (
          showCreateForm ? (
            <form className="move-folder-create-form" onSubmit={handleCreateSubmit}>
              <AppTextField
                fullWidth
                inputRef={inputRef}
                label="Tên thư mục mới"
                placeholder="vd: HSK 1"
                value={newFolderName}
                disabled={submitting}
                slotProps={{ htmlInput: { maxLength: 80 } }}
                onChange={(e) => {
                  setNewFolderName(e.target.value);
                  if (error) setError('');
                }}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                {folders.length > 0 && (
                  <AppButton
                    type="button"
                    className="btn"
                    disabled={submitting}
                    onClick={() => {
                      setShowCreateForm(false);
                      setError('');
                    }}
                  >
                    Đóng
                  </AppButton>
                )}
                <AppButton
                  type="submit"
                  className="btn btn-primary"
                  style={{ fontWeight: 700 }}
                  disabled={submitting}
                >
                  {submitting ? '⏳ Đang xử lý…' : 'Tạo & chuyển vào đây'}
                </AppButton>
              </div>
            </form>
          ) : (
            <div>
              <AppButton
                type="button"
                className="btn"
                disabled={submitting}
                onClick={() => setShowCreateForm(true)}
              >
                ➕ Tạo thư mục mới
              </AppButton>
            </div>
          )
        )}

        {error && (
          <div className="auth-message error" role="alert">
            {error}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <AppButton type="button" className="btn" onClick={handleClose} disabled={submitting}>
            Hủy
          </AppButton>
        </div>
      </div>
    </AppDialog>
  );
};

/**
 * Màn hình "Bài học của tôi": hiển thị các folder lưu trữ bài học.
 * Chưa có folder thì hướng dẫn tạo folder; các bài chưa xếp folder vẫn
 * hiển thị bên dưới để không bị mất quyền truy cập.
 */
export const MyLessonsView: React.FC<MyLessonsViewProps> = ({
  user,
  folders,
  availableLessons,
  uncategorizedLessons,
  foldersError,
  onOpenFolder,
  onOpenLesson,
  onCreateFolder,
  onMoveLessonToFolder,
  onCreateAndMoveLessonToFolder,
  onGoQuiz,
  onSignIn,
  readingPassages = [],
}) => {
  const [moveTarget, setMoveTarget] = useState<Lesson | null>(null);
  const [movingKey, setMovingKey] = useState<string | null>(null);
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [dropFolderId, setDropFolderId] = useState<string | null>(null);

  if (!user) {
    return (
      <div className="my-lessons-view">
        <PageHeader
          className="home-hero"
          title="📚 Bài học của tôi"
          subtitle="Đăng nhập để tạo folder và quản lý bài học riêng của bạn."
        />
        <div className="empty-state-card">
          <h2 style={{ color: 'var(--primary)', marginBottom: 8 }}>Bạn chưa đăng nhập</h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
            Đăng nhập để tạo folder và quản lý bài học riêng của bạn.
          </p>
          <AppButton className="btn btn-primary" onClick={onSignIn}>
            👤 Đăng nhập
          </AppButton>
        </div>
      </div>
    );
  }

  const ownerName = user.username || 'Bạn';
  const lessonMap = buildLessonMap(availableLessons);
  const passageMap = buildPassageMap(readingPassages);
  const keyOf = (lesson: Lesson) => lessonRefKey(lesson.ownerId || user.id, lesson.id);

  const runMoveToFolder = async (lesson: Lesson, folderId: string) => {
    if (!onMoveLessonToFolder || movingKey) return;
    const key = keyOf(lesson);
    setMovingKey(key);
    try {
      await onMoveLessonToFolder(lesson, folderId);
    } finally {
      setMovingKey((prev) => (prev === key ? null : prev));
    }
  };

  const runCreateAndMoveToFolder = async (lesson: Lesson, folderName: string) => {
    if (!onCreateAndMoveLessonToFolder || movingKey) return;
    const key = keyOf(lesson);
    setMovingKey(key);
    try {
      await onCreateAndMoveLessonToFolder(lesson, folderName);
    } finally {
      setMovingKey((prev) => (prev === key ? null : prev));
    }
  };

  const handleLessonDragStart = (e: React.DragEvent<HTMLDivElement>, lesson: Lesson) => {
    if (!onMoveLessonToFolder || movingKey) return;
    const key = keyOf(lesson);
    setDraggingKey(key);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(
      LESSON_DRAG_MIME,
      JSON.stringify({ ownerId: lesson.ownerId || user.id, lessonId: lesson.id })
    );
    e.dataTransfer.setData('text/plain', lesson.name);
  };

  const handleLessonDragEnd = () => {
    setDraggingKey(null);
    setDropFolderId(null);
  };

  const handleFolderDragOver = (e: React.DragEvent<HTMLButtonElement>, folder: LessonFolder) => {
    if (!onMoveLessonToFolder || movingKey) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dropFolderId !== folder.id) setDropFolderId(folder.id);
  };

  const handleFolderDragLeave = (e: React.DragEvent<HTMLButtonElement>, folder: LessonFolder) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    if (dropFolderId === folder.id) setDropFolderId(null);
  };

  const handleFolderDrop = (e: React.DragEvent<HTMLButtonElement>, folder: LessonFolder) => {
    e.preventDefault();
    const activeDragKey = draggingKey;
    setDropFolderId(null);
    setDraggingKey(null);
    if (!onMoveLessonToFolder || movingKey) return;

    let targetLesson: Lesson | undefined;
    const raw = e.dataTransfer.getData(LESSON_DRAG_MIME);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as { ownerId?: string; lessonId?: string };
        if (parsed.lessonId) {
          targetLesson = uncategorizedLessons.find(
            (item) =>
              item.id === parsed.lessonId &&
              (!parsed.ownerId || (item.ownerId || user.id) === parsed.ownerId)
          );
        }
      } catch {
        // Fallback sang draggingKey bên dưới nếu dataTransfer không parse được.
      }
    }
    if (!targetLesson && activeDragKey) {
      targetLesson = uncategorizedLessons.find((item) => keyOf(item) === activeDragKey);
    }
    if (!targetLesson) return;

    void runMoveToFolder(targetLesson, folder.id).catch(() => {
      // Lỗi đã được App.tsx báo qua syncError banner.
    });
  };

  return (
    <div className="my-lessons-view">
      <PageHeader
        className="home-hero"
        title="📚 Bài học của tôi"
        subtitle={
          folders.length > 0
            ? `Bạn có ${folders.length} folder. Mở folder để xem hoặc thêm bài học.`
            : 'Tạo folder để lưu trữ và sắp xếp các bài học của bạn.'
        }
        actions={
          <div className="my-lessons-actions">
            {onGoQuiz && (
              <AppButton type="button" className="btn" onClick={onGoQuiz}>
                🎯 Quiz tổng hợp
              </AppButton>
            )}
            <AppButton type="button" className="btn btn-primary" onClick={onCreateFolder}>
              📁 Tạo folder
            </AppButton>
          </div>
        }
      />

      {foldersError && (
        <div className="info-banner warn">
          <span>
            ⚠️ Không tải được folder: {foldersError}. Nếu đây là lần đầu dùng tính
            năng này, hãy chạy các file <code>supabase-lesson-folders.sql</code>,{' '}
            <code>supabase-reading-passage-folders.sql</code> và{' '}
            <code>supabase-folder-item-order.sql</code> trong Supabase SQL Editor.
          </span>
        </div>
      )}

      {folders.length > 0 ? (
        <section className="home-section">
          <div className="home-section-head">
            <h2>
              <span aria-hidden="true">📁</span> Folder của tôi
            </h2>
            <span className="home-section-count">{folders.length} folder</span>
          </div>
          <div className="folder-widget-grid">
            {folders.map((folder) => (
              <FolderWidget
                key={folder.id}
                folder={folder}
                lessons={resolveFolderLessons(folder, lessonMap)}
                passages={resolveFolderPassages(folder, passageMap)}
                onOpen={onOpenFolder}
                isDropTarget={dropFolderId === folder.id}
                onDragOver={onMoveLessonToFolder ? handleFolderDragOver : undefined}
                onDragLeave={onMoveLessonToFolder ? handleFolderDragLeave : undefined}
                onDrop={onMoveLessonToFolder ? handleFolderDrop : undefined}
              />
            ))}
          </div>
        </section>
      ) : (
        <div className="empty-state-card folder-empty-card">
          <div className="folder-empty-icon" aria-hidden="true">
            📁
          </div>
          <h2 style={{ color: 'var(--primary)', marginBottom: 8 }}>
            Chưa có folder nào
          </h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
            Tạo folder đầu tiên (ví dụ <strong>HSK1</strong>), sau đó bạn có thể tạo bài
            học mới hoặc thêm các bài đã có vào folder.
          </p>
          <AppButton className="btn btn-primary" onClick={onCreateFolder}>
            📁 Tạo folder
          </AppButton>
        </div>
      )}

      {uncategorizedLessons.length > 0 && (
        <section className="home-section">
          <div className="home-section-head">
            <h2>
              <span aria-hidden="true">📖</span> Bài học chưa xếp folder
            </h2>
            <span className="home-section-count">{uncategorizedLessons.length} bài</span>
          </div>
          <div className="my-lesson-widget-grid">
            {uncategorizedLessons.map((lesson) => {
              const key = keyOf(lesson);
              return (
                <MyLessonWidget
                  key={key}
                  lesson={lesson}
                  ownerName={ownerName}
                  onOpen={onOpenLesson}
                  onMoveToFolder={onMoveLessonToFolder ? setMoveTarget : undefined}
                  draggable={Boolean(onMoveLessonToFolder)}
                  isDragging={draggingKey === key}
                  moving={movingKey === key}
                  onDragStart={handleLessonDragStart}
                  onDragEnd={handleLessonDragEnd}
                />
              );
            })}
          </div>
        </section>
      )}

      {onMoveLessonToFolder && (
        <MoveToFolderDialog
          lesson={moveTarget}
          folders={folders}
          lessonMap={lessonMap}
          passageMap={passageMap}
          onClose={() => setMoveTarget(null)}
          onSelectFolder={runMoveToFolder}
          onCreateAndMove={onCreateAndMoveLessonToFolder ? runCreateAndMoveToFolder : undefined}
        />
      )}
    </div>
  );
};
