import { Lesson } from '../types';

const LEGACY_LESSONS_KEY = 'tuvung_app_lessons_v1';
const CACHE_PREFIX = 'tuvung_app_lessons_v1:u:';
const ACTIVE_PREFIX = 'tuvung_app_active_lesson_v1:';
const MIGRATED_PREFIX = 'tuvung_migrated:';
/** Cờ chung cho cả trình duyệt: dữ liệu cũ chỉ được hỏi nhập 1 lần. */
const MIGRATED_GLOBAL_KEY = 'tuvung_legacy_handled_v1';

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function isLessonArray(value: unknown): value is Lesson[] {
  return (
    Array.isArray(value) &&
    value.every(
      (lesson) =>
        Boolean(lesson) &&
        typeof lesson === 'object' &&
        typeof (lesson as Lesson).name === 'string' &&
        Array.isArray((lesson as Lesson).items)
    )
  );
}

/** Dữ liệu của phiên bản trước khi có đăng nhập. */
export function loadLegacyLessons(): Lesson[] | null {
  const value = readJson<unknown>(LEGACY_LESSONS_KEY);
  return isLessonArray(value) ? value : null;
}

/**
 * Bài học chỉ được lưu trên Supabase, không dùng localStorage nữa.
 * Hàm này dọn các bản cache do phiên bản trước để lại trên máy.
 */
export function purgeCachedLessons() {
  try {
    const staleKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(CACHE_PREFIX)) staleKeys.push(key);
    }
    staleKeys.forEach((key) => localStorage.removeItem(key));
  } catch {
    // Bỏ qua lỗi chế độ riêng tư / localStorage bị chặn.
  }
}

export function loadActiveKey(scope: string): string | null {
  try {
    return localStorage.getItem(ACTIVE_PREFIX + scope);
  } catch {
    return null;
  }
}

export function saveActiveKey(scope: string, key: string) {
  try {
    localStorage.setItem(ACTIVE_PREFIX + scope, key);
  } catch {
    // ignore
  }
}

export function isLegacyMigrated(userId: string): boolean {
  try {
    return Boolean(
      localStorage.getItem(MIGRATED_PREFIX + userId) ||
        localStorage.getItem(MIGRATED_GLOBAL_KEY)
    );
  } catch {
    return false;
  }
}

export function markLegacyMigrated(userId: string, status: 'imported' | 'skipped') {
  try {
    localStorage.setItem(MIGRATED_PREFIX + userId, status);
    localStorage.setItem(MIGRATED_GLOBAL_KEY, status);
  } catch {
    // ignore
  }
}

/** Xoá dữ liệu của phiên bản cũ sau khi đã xử lý xong, tránh nhập lặp. */
export function clearLegacyLessons() {
  try {
    localStorage.removeItem(LEGACY_LESSONS_KEY);
  } catch {
    // ignore
  }
}
