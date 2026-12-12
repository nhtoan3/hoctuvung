import React from 'react';
import { AuthUser, Lesson, LessonFolder, ReadingPassage } from '../types';
import {
  buildLessonMap,
  buildPassageMap,
  resolveFolderLessons,
  resolveFolderPassages,
} from '../utils/folderHelpers';
import { AppButton } from '../ui/AppButton';
import { ReadingHistorySection } from './reading/ReadingHistorySection';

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
  onGoQuiz?: () => void;
  onSignIn: () => void;
  /** Đoạn văn luyện đọc của tôi + được chia sẻ với tôi. */
  readingPassages?: ReadingPassage[];
  readingPassagesError?: string;
  /** Mở đoạn văn ở màn hình riêng (route /reading/:passageId). */
  onOpenPassage?: (passage: ReadingPassage) => void;
  onSharePassage?: (passage: ReadingPassage) => void;
  onDeletePassage?: (passage: ReadingPassage) => void;
  onCreatePassage?: () => void;
}

interface MyLessonWidgetProps {
  lesson: Lesson;
  ownerName: string;
  onOpen: (lesson: Lesson) => void;
}

/** Một widget bài học: tên bài, người tạo, số từ và vài từ mẫu. */
export const MyLessonWidget: React.FC<MyLessonWidgetProps> = ({
  lesson,
  ownerName,
  onOpen,
}) => {
  const items = lesson.items || [];
  const isDialogue = lesson.kind === 'dialogue';
  const turns = lesson.dialogue?.turns || [];
  const dialogueSamples = turns.slice(0, 2);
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
          {isDialogue ? '💬' : '📖'}
        </span>
        <span className="my-lesson-widget-heading">
          <span className="lesson-widget-title">{lesson.name}</span>
          <span className="lesson-widget-meta">
            {isDialogue ? (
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

      {isDialogue ? (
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
    </button>
  );
};

interface FolderWidgetProps {
  folder: LessonFolder;
  lessons: Lesson[];
  passages?: ReadingPassage[];
  onOpen: (folder: LessonFolder) => void;
}

/** Widget folder: tên folder + số bài (kể cả đoạn văn) + vài tên mẫu. */
const FolderWidget: React.FC<FolderWidgetProps> = ({ folder, lessons, passages = [], onOpen }) => {
  const total = lessons.length + passages.length;
  const sampleNames = [
    ...lessons.slice(0, 2).map((lesson) => lesson.name),
    ...passages.slice(0, 2).map((passage) => passage.title || 'Đoạn văn luyện đọc'),
  ].slice(0, 2);
  return (
    <button
      type="button"
      className="folder-widget"
      onClick={() => onOpen(folder)}
      title={`Mở folder "${folder.name}"`}
    >
      <span className="folder-widget-icon" aria-hidden="true">
        📁
      </span>
      <span className="folder-widget-body">
        <span className="folder-widget-title">{folder.name}</span>
        <span className="folder-widget-meta">
          <strong>{total}</strong> bài học
        </span>
        {sampleNames.length > 0 ? (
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
  onGoQuiz,
  onSignIn,
  readingPassages = [],
  readingPassagesError,
  onOpenPassage,
  onSharePassage,
  onDeletePassage,
  onCreatePassage,
}) => {
  if (!user) {
    return (
      <div className="empty-state-card">
        <h2 style={{ color: 'var(--primary)', marginBottom: 8 }}>Bạn chưa đăng nhập</h2>
        <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
          Đăng nhập để tạo folder và quản lý bài học riêng của bạn.
        </p>
        <AppButton className="btn btn-primary" onClick={onSignIn}>
          👤 Đăng nhập
        </AppButton>
      </div>
    );
  }

  const ownerName = user.username || 'Bạn';
  const lessonMap = buildLessonMap(availableLessons);
  const passageMap = buildPassageMap(readingPassages);

  return (
    <div className="my-lessons-view">
      <div className="home-hero">
        <div>
          <h1>📚 Bài học của tôi</h1>
          <p className="subtitle">
            {folders.length > 0
              ? `Bạn có ${folders.length} folder. Mở folder để xem hoặc thêm bài học.`
              : 'Tạo folder để lưu trữ và sắp xếp các bài học của bạn.'}
          </p>
        </div>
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
      </div>

      {foldersError && (
        <div className="info-banner warn">
          <span>
            ⚠️ Không tải được folder: {foldersError}. Nếu đây là lần đầu dùng tính
            năng này, hãy chạy file <code>supabase-lesson-folders.sql</code> trong
            Supabase SQL Editor.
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

      {readingPassagesError && (
        <div className="info-banner warn">
          <span>
            ⚠️ Không tải được đoạn văn luyện đọc: {readingPassagesError}. Nếu đây là lần đầu
            dùng tính năng này, hãy chạy các file <code>supabase-reading-passages.sql</code>,{' '}
            <code>supabase-reading-passages-extend.sql</code> và{' '}
            <code>supabase-reading-passages-questions.sql</code> trong Supabase SQL Editor.
          </span>
        </div>
      )}

      <ReadingHistorySection
        passages={readingPassages}
        currentUserId={user.id}
        onCreate={onCreatePassage}
        onOpen={(passage) => onOpenPassage?.(passage)}
        onShare={onSharePassage}
        onDelete={onDeletePassage}
      />

      {uncategorizedLessons.length > 0 && (
        <section className="home-section">
          <div className="home-section-head">
            <h2>
              <span aria-hidden="true">📖</span> Bài học chưa xếp folder
            </h2>
            <span className="home-section-count">{uncategorizedLessons.length} bài</span>
          </div>
          <div className="my-lesson-widget-grid">
            {uncategorizedLessons.map((lesson) => (
              <MyLessonWidget
                key={`${lesson.ownerId || 'unknown'}:${lesson.id}`}
                lesson={lesson}
                ownerName={ownerName}
                onOpen={onOpenLesson}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
