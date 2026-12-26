import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { appPaths } from '../../routing';
import {
  GlobalSearchResult,
  SearchDialogueHit,
  SearchFolderHit,
  SearchLessonHit,
  SearchPassageHit,
  SearchWordHit,
} from '../../types';

interface SearchHitListProps {
  result: GlobalSearchResult | null;
  query: string;
  /** Gọi sau khi người dùng bấm một kết quả (để đóng overlay / hộp thoại). */
  onNavigate?: () => void;
}

function lessonPath(hit: { ownerId: string; lessonId: string; isOwn: boolean }): string {
  return hit.isOwn
    ? appPaths.lesson(hit.ownerId, hit.lessonId)
    : appPaths.library(hit.ownerId, hit.lessonId);
}

/**
 * Danh sách kết quả tìm kiếm nhóm theo loại, dùng chung cho overlay trên brand
 * bar và trang `/search`. Điều hướng bằng `appPaths` để khớp HashRouter.
 */
export const SearchHitList: React.FC<SearchHitListProps> = ({ result, query, onNavigate }) => {
  const navigate = useNavigate();
  const location = useLocation();

  if (!result) return null;

  const go = (path: string) => {
    onNavigate?.();
    // Mở chi tiết từ tìm kiếm: nhớ trang hiện tại để đóng modal quay lại đúng chỗ.
    const isDetail =
      path.startsWith('/lessons/') ||
      path.startsWith('/library/') ||
      path.startsWith('/reading/');
    navigate(path, isDetail ? { state: { from: location.pathname + location.search } } : undefined);
  };

  const { groups } = result;
  const total = Object.values(result.counts).reduce((sum, value) => sum + value, 0);

  if (total === 0) {
    return (
      <p className="search-empty">
        Không tìm thấy kết quả cho “{query}”. Thử từ khoá ngắn hơn, chữ Hán hoặc pinyin.
      </p>
    );
  }

  const renderLesson = (hit: SearchLessonHit) => (
    <button
      key={`lesson:${hit.ownerId}:${hit.lessonId}`}
      type="button"
      className="search-hit"
      onClick={() => go(lessonPath(hit))}
    >
      <span className="search-hit-title">
        {hit.kind === 'note' ? '📝' : hit.kind === 'dialogue' ? '💬' : '📚'} {hit.name}
      </span>
      <span className="search-hit-meta">
        {hit.kind === 'note'
          ? 'Ngữ pháp'
          : `${hit.kind === 'dialogue' ? 'Hội thoại' : 'Từ vựng'} • ${hit.itemCount} mục`}
        {hit.authorName ? ` • 👤 ${hit.authorName}` : ''}
        {hit.isPublic ? ' • Công khai' : ''}
      </span>
    </button>
  );

  const renderWord = (hit: SearchWordHit, index: number) => (
    <button
      key={`word:${hit.ownerId}:${hit.lessonId}:${index}`}
      type="button"
      className="search-hit"
      onClick={() => go(lessonPath(hit))}
    >
      <span className="search-hit-title">
        <strong>{hit.hanzi}</strong>
        {hit.pinyin ? <span className="search-hit-pinyin">{hit.pinyin}</span> : null}
        {hit.meaning ? <span className="search-hit-meaning">{hit.meaning}</span> : null}
      </span>
      <span className="search-hit-meta">trong bài “{hit.lessonName}”</span>
    </button>
  );

  const renderDialogue = (hit: SearchDialogueHit, index: number) => (
    <button
      key={`dialogue:${hit.ownerId}:${hit.lessonId}:${index}`}
      type="button"
      className="search-hit"
      onClick={() => go(lessonPath(hit))}
    >
      <span className="search-hit-title">
        {hit.speaker ? <span className="search-hit-speaker">{hit.speaker}:</span> : null}
        <strong>{hit.hanzi}</strong>
        {hit.meaning ? <span className="search-hit-meaning">{hit.meaning}</span> : null}
      </span>
      <span className="search-hit-meta">trong bài “{hit.lessonName}”</span>
    </button>
  );

  const renderPassage = (hit: SearchPassageHit) => (
    <button
      key={`passage:${hit.id}`}
      type="button"
      className="search-hit"
      onClick={() => go(appPaths.readingPassage(hit.id))}
    >
      <span className="search-hit-title">📖 {hit.title}</span>
      {hit.titleMeaning ? <span className="search-hit-meta">{hit.titleMeaning}</span> : null}
      {hit.snippet ? <span className="search-hit-snippet">{hit.snippet}</span> : null}
      {hit.authorName ? <span className="search-hit-meta">👤 {hit.authorName}</span> : null}
    </button>
  );

  const renderFolder = (hit: SearchFolderHit) => (
    <button
      key={`folder:${hit.id}`}
      type="button"
      className="search-hit"
      onClick={() => go(appPaths.folder(hit.id))}
    >
      <span className="search-hit-title">📁 {hit.name}</span>
      <span className="search-hit-meta">
        {hit.lessonCount} bài • {hit.passageCount} đoạn văn
      </span>
    </button>
  );

  return (
    <div className="search-groups">
      {groups.lessons.length > 0 && (
        <section className="search-group" aria-label="Bài học">
          <h4 className="search-group-title">📚 Bài học</h4>
          {groups.lessons.map(renderLesson)}
        </section>
      )}
      {groups.words.length > 0 && (
        <section className="search-group" aria-label="Từ vựng">
          <h4 className="search-group-title">🔤 Từ vựng</h4>
          {groups.words.map(renderWord)}
        </section>
      )}
      {groups.dialogue.length > 0 && (
        <section className="search-group" aria-label="Hội thoại">
          <h4 className="search-group-title">💬 Hội thoại</h4>
          {groups.dialogue.map(renderDialogue)}
        </section>
      )}
      {groups.passages.length > 0 && (
        <section className="search-group" aria-label="Đoạn văn">
          <h4 className="search-group-title">📖 Đoạn văn</h4>
          {groups.passages.map(renderPassage)}
        </section>
      )}
      {groups.folders.length > 0 && (
        <section className="search-group" aria-label="Folder">
          <h4 className="search-group-title">📁 Folder</h4>
          {groups.folders.map(renderFolder)}
        </section>
      )}
    </div>
  );
};
