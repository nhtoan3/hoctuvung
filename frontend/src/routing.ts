/**
 * Định nghĩa URL cho các màn hình chính. Dùng cùng một nơi để cả điều hướng
 * lẫn đọc route luôn khớp nhau.
 */

export type AppRoute =
  | { name: 'home' }
  | { name: 'lessons' }
  | { name: 'folder'; folderId: string }
  | { name: 'lesson'; ownerId: string; lessonId: string; folderId?: string }
  | { name: 'library'; ownerId: string; lessonId: string }
  | { name: 'reading'; passageId: string }
  | { name: 'quiz' }
  | { name: 'search'; query: string }
  | { name: 'admin' }
  | { name: 'settings' }
  | { name: 'login' }
  | { name: 'unknown' };

const encode = encodeURIComponent;

export const appPaths = {
  home: '/',
  lessons: '/lessons',
  admin: '/admin',
  folder: (folderId: string) => `/lessons/folders/${encode(folderId)}`,
  lesson: (ownerId: string, lessonId: string, folderId?: string) =>
    folderId
      ? `/lessons/folders/${encode(folderId)}/lessons/${encode(ownerId)}/${encode(lessonId)}`
      : `/lessons/${encode(ownerId)}/${encode(lessonId)}`,
  library: (ownerId: string, lessonId: string) =>
    `/library/${encode(ownerId)}/${encode(lessonId)}`,
  /** Màn hình đọc một đoạn văn luyện đọc riêng biệt. */
  readingPassage: (passageId: string) => `/reading/${encode(passageId)}`,
  /** Màn hình quiz tổng hợp từ tất cả bài của user. */
  quiz: '/quiz',
  /** Trang kết quả tìm kiếm toàn hệ thống. */
  search: (query: string) => `/search?q=${encode(query)}`,
  /** Trang cài đặt giao diện. */
  settings: '/settings',
  /** Trang đăng nhập riêng (theo template login.html). */
  login: '/login',
};

/**
 * Đọc `location.pathname` (kèm `location.search` cho trang tìm kiếm) thành
 * màn hình tương ứng.
 */
export function parseAppRoute(pathname: string, search = ''): AppRoute {
  const segments = pathname
    .split('/')
    .filter(Boolean)
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    });

  if (segments.length === 0) return { name: 'home' };
  if (segments[0] === 'admin') return { name: 'admin' };
  if (segments[0] === 'settings') return { name: 'settings' };
  if (segments[0] === 'login') return { name: 'login' };

  if (segments[0] === 'library' && segments.length >= 3) {
    return { name: 'library', ownerId: segments[1], lessonId: segments[2] };
  }

  if (segments[0] === 'reading' && segments.length >= 2) {
    return { name: 'reading', passageId: segments[1] };
  }

  if (segments[0] === 'quiz') {
    return { name: 'quiz' };
  }

  if (segments[0] === 'search') {
    const query = (new URLSearchParams(search).get('q') || '').trim();
    return { name: 'search', query };
  }

  if (segments[0] === 'lessons') {
    if (segments.length === 1) return { name: 'lessons' };

    if (segments[1] === 'folders') {
      if (segments.length === 3) {
        return { name: 'folder', folderId: segments[2] };
      }
      // /lessons/folders/:folderId/lessons/:ownerId/:lessonId
      if (segments.length >= 6 && segments[3] === 'lessons') {
        return {
          name: 'lesson',
          folderId: segments[2],
          ownerId: segments[4],
          lessonId: segments[5],
        };
      }
      return { name: 'unknown' };
    }

    if (segments.length >= 3) {
      return { name: 'lesson', ownerId: segments[1], lessonId: segments[2] };
    }
  }

  return { name: 'unknown' };
}
