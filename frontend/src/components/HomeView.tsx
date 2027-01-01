import React from 'react';
import { AuthUser, Lesson, ReadingPassage } from '../types';
import { AppButton } from '../ui/AppButton';
import { ReadingHistorySection } from './reading/ReadingHistorySection';
import { PageHeader } from './PageHeader';

interface HomeViewProps {
  user: AuthUser | null;
  publicLessons: Lesson[];
  sharedLessons: Lesson[];
  /** Số bài học cá nhân của người dùng đang đăng nhập. */
  ownCount?: number;
  onOpenLesson: (lesson: Lesson) => void;
  onGoMyLessons: () => void;
  onSignIn: () => void;
  /** Đoạn văn luyện đọc công khai. */
  publicPassages?: ReadingPassage[];
  /** Mở đoạn văn ở màn hình riêng (route /reading/:passageId). */
  onOpenPassage?: (passage: ReadingPassage) => void;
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
          {lesson.kind === 'note' ? (
            <>
              📝 <strong>Ngữ pháp</strong> •{' '}
            </>
          ) : lesson.kind === 'dialogue' ? (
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
  ownCount = 0,
  onOpenLesson,
  onGoMyLessons,
  onSignIn,
  publicPassages = [],
  onOpenPassage,
}) => {
  const empty =
    publicLessons.length === 0 && sharedLessons.length === 0 && publicPassages.length === 0;

  const kpiCards = [
    {
      label: 'Bài công khai',
      value: publicLessons.length,
      foot: 'Sẵn sàng học ngay',
    },
    {
      label: 'Được chia sẻ',
      value: sharedLessons.length,
      foot: user ? 'Chia sẻ riêng với bạn' : 'Đăng nhập để xem',
    },
    {
      label: 'Bài học của tôi',
      value: user ? ownCount : '—',
      foot: user ? 'Bài tự tạo của bạn' : 'Đăng nhập để tạo bài',
    },
    {
      label: 'Đoạn văn công khai',
      value: publicPassages.length,
      foot: 'Luyện đọc cộng đồng',
    },
  ];

  return (
    <div className="home-view">
      <PageHeader
        className="home-hero"
        title="Khám phá"
        subtitle="Bài học công khai của cộng đồng và bài được người khác chia sẻ riêng cho bạn."
        actions={
          user ? (
            <AppButton type="button" className="btn" onClick={onGoMyLessons}>
              📚 Bài học của tôi
            </AppButton>
          ) : undefined
        }
      />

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

      <section className="home-kpi-grid" aria-label="Tổng quan thư viện">
        {kpiCards.map((card) => (
          <div key={card.label} className="home-kpi-card">
            <span className="home-kpi-label">{card.label}</span>
            <strong className="home-kpi-value">{card.value}</strong>
            <span className="home-kpi-foot">{card.foot}</span>
          </div>
        ))}
      </section>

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
