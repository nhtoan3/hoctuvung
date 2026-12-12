import React from 'react';
import { AuthUser, Lesson, ReadingPassage } from '../types';
import { AppButton } from '../ui/AppButton';
import { PassageReader } from './reading/PassageReader';
import { ReadingHistorySection } from './reading/ReadingHistorySection';

interface HomeViewProps {
  user: AuthUser | null;
  publicLessons: Lesson[];
  sharedLessons: Lesson[];
  onOpenLesson: (lesson: Lesson) => void;
  onGoMyLessons: () => void;
  onSignIn: () => void;
  /** Đoạn văn luyện đọc công khai. */
  publicPassages?: ReadingPassage[];
  openPassage?: ReadingPassage | null;
  onOpenPassage?: (passage: ReadingPassage) => void;
  onClosePassage?: () => void;
  onPlayAudio?: (text: string) => void;
}

interface LessonWidgetProps {
  lesson: Lesson;
  kind: 'public' | 'shared';
  /** Chủ bài chính là người đang đăng nhập. */
  isOwn?: boolean;
  onOpen: (lesson: Lesson) => void;
}

/** Một widget bài học: tên bài + số từ + người chia sẻ + icon loại chia sẻ. */
const LessonWidget: React.FC<LessonWidgetProps> = ({ lesson, kind, isOwn = false, onOpen }) => {
  const isPublic = kind === 'public';
  const author = lesson.authorName?.trim();
  const authorLabel = isOwn
    ? 'Bạn'
    : author || (isPublic ? 'Thành viên cộng đồng' : 'Người dùng khác');
  return (
    <button
      type="button"
      className={`lesson-widget ${isPublic ? 'is-public' : 'is-shared'}`}
      onClick={() => onOpen(lesson)}
      title={`Mở bài "${lesson.name}"`}
    >
      <span className="lesson-widget-icon" aria-hidden="true">
        {isPublic ? '🌐' : '👥'}
      </span>
      <span className="lesson-widget-body">
        <span className="lesson-widget-title">{lesson.name}</span>
        <span className="lesson-widget-meta">
          {lesson.kind === 'dialogue' ? (
            <>
              <strong>💬 {lesson.dialogue?.turns.length ?? 0}</strong> lượt •{' '}
            </>
          ) : (
            <>
              <strong>{lesson.items?.length || 0}</strong> từ •{' '}
            </>
          )}
          {isPublic ? 'Công khai' : 'Được chia sẻ với bạn'}
        </span>
        <span className="lesson-widget-author" title={`Người chia sẻ: ${authorLabel}`}>
          <span aria-hidden="true">👤</span>
          <span className="lesson-widget-author-name">{authorLabel}</span>
        </span>
      </span>
      <span className="lesson-widget-arrow" aria-hidden="true">
        ›
      </span>
    </button>
  );
};

/**
 * Trang chủ: khám phá các bài học công khai và các bài người khác
 * chia sẻ riêng cho tài khoản đang đăng nhập.
 */
export const HomeView: React.FC<HomeViewProps> = ({
  user,
  publicLessons,
  sharedLessons,
  onOpenLesson,
  onGoMyLessons,
  onSignIn,
  publicPassages = [],
  openPassage = null,
  onOpenPassage,
  onClosePassage,
  onPlayAudio,
}) => {
  const empty =
    publicLessons.length === 0 && sharedLessons.length === 0 && publicPassages.length === 0;

  return (
    <div className="home-view">
      <div className="home-hero">
        <div>
          <h1>Khám phá</h1>
          <p className="subtitle">
            Bài học công khai của cộng đồng và bài được người khác chia sẻ riêng cho bạn.
          </p>
        </div>
        {user && (
          <AppButton type="button" className="btn" onClick={onGoMyLessons}>
            📚 Bài học của tôi
          </AppButton>
        )}
      </div>

      {!user && (
        <div className="info-banner">
          <span>
            👀 Bạn đang ở chế độ khách — chỉ xem được các bài học được chia sẻ công khai.
          </span>
          <AppButton type="button" className="btn btn-primary" onClick={onSignIn}>
            Đăng nhập
          </AppButton>
        </div>
      )}

      {sharedLessons.length > 0 && (
        <section className="home-section">
          <div className="home-section-head">
            <h2>
              <span aria-hidden="true">👥</span> Được chia sẻ với tôi
            </h2>
            <span className="home-section-count">{sharedLessons.length} bài</span>
          </div>
          <div className="lesson-widget-grid">
            {sharedLessons.map((lesson) => (
              <LessonWidget
                key={`${lesson.ownerId || 'unknown'}:${lesson.id}`}
                lesson={lesson}
                kind="shared"
                isOwn={Boolean(user && lesson.ownerId === user.id)}
                onOpen={onOpenLesson}
              />
            ))}
          </div>
        </section>
      )}

      {publicLessons.length > 0 && (
        <section className="home-section">
          <div className="home-section-head">
            <h2>
              <span aria-hidden="true">🌐</span> Bài học công khai
            </h2>
            <span className="home-section-count">{publicLessons.length} bài</span>
          </div>
          <div className="lesson-widget-grid">
            {publicLessons.map((lesson) => (
              <LessonWidget
                key={`${lesson.ownerId || 'unknown'}:${lesson.id}`}
                lesson={lesson}
                kind="public"
                isOwn={Boolean(user && lesson.ownerId === user.id)}
                onOpen={onOpenLesson}
              />
            ))}
          </div>
        </section>
      )}

      {publicPassages.length > 0 && (
        <ReadingHistorySection
          passages={publicPassages}
          currentUserId={user?.id}
          title={
            <>
              <span aria-hidden="true">📖</span> Đoạn văn công khai
            </>
          }
          emptyText="Chưa có đoạn văn công khai nào."
          onOpen={(passage) => onOpenPassage?.(passage)}
        />
      )}

      {openPassage && onPlayAudio && (
        <PassageReader
          key={openPassage.id}
          passage={openPassage}
          onPlayAudio={onPlayAudio}
          onClose={onClosePassage}
          isOwn={Boolean(user) && openPassage.userId === user!.id}
          canGrade={Boolean(user)}
          onRequestLogin={onSignIn}
        />
      )}

      {empty && (
        <div className="empty-state-card">
          <h2 style={{ color: 'var(--primary)', marginBottom: 8 }}>
            Chưa có bài học
          </h2>
          <p style={{ color: 'var(--text-muted)' }}>
            {user
              ? 'Khi có người chia sẻ bài công khai hoặc chia sẻ riêng cho bạn, bài học sẽ xuất hiện ở đây.'
              : 'Đăng nhập để tạo bài học riêng, hoặc quay lại sau khi có người chia sẻ bài công khai.'}
          </p>
        </div>
      )}
    </div>
  );
};
