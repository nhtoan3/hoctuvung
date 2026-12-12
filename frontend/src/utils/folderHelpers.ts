import { Lesson, LessonFolder, LessonRef, ReadingPassage } from '../types';

/** Khóa duy nhất cho một bài học (khác chủ bài vẫn có thể trùng id). */
export function lessonRefKey(ownerId: string | undefined, lessonId: string): string {
  return `${ownerId || 'unknown'}:${lessonId}`;
}

export function refOf(lesson: Lesson): LessonRef {
  return { ownerId: lesson.ownerId || '', lessonId: lesson.id };
}

/** Map khóa bài học -> bài, dùng để hiển thị các bài được folder tham chiếu. */
export function buildLessonMap(lessons: Lesson[]): Map<string, Lesson> {
  const map = new Map<string, Lesson>();
  for (const lesson of lessons) {
    map.set(lessonRefKey(lesson.ownerId, lesson.id), lesson);
  }
  return map;
}

/** Các bài còn tồn tại (bài đã xóa / hết được chia sẻ sẽ bị bỏ qua). */
export function resolveFolderLessons(
  folder: LessonFolder,
  lessonMap: Map<string, Lesson>
): Lesson[] {
  const list: Lesson[] = [];
  for (const item of folder.items) {
    const lesson = lessonMap.get(lessonRefKey(item.ownerId, item.lessonId));
    if (lesson) list.push(lesson);
  }
  return list;
}

/** Map id đoạn văn -> đoạn văn, dùng để hiển thị các đoạn được folder tham chiếu. */
export function buildPassageMap(passages: ReadingPassage[]): Map<string, ReadingPassage> {
  const map = new Map<string, ReadingPassage>();
  for (const passage of passages) {
    map.set(passage.id, passage);
  }
  return map;
}

/** Các đoạn văn còn xem được trong folder (đoạn đã xóa/hết quyền sẽ bị bỏ qua). */
export function resolveFolderPassages(
  folder: LessonFolder,
  passageMap: Map<string, ReadingPassage>
): ReadingPassage[] {
  const list: ReadingPassage[] = [];
  for (const passageId of folder.passageIds || []) {
    const passage = passageMap.get(passageId);
    if (passage) list.push(passage);
  }
  return list;
}

/** Map khóa bài học -> tên folder đang chứa bài đó. */
export function folderNameByRef(folders: LessonFolder[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const folder of folders) {
    for (const item of folder.items) {
      map.set(lessonRefKey(item.ownerId, item.lessonId), folder.name);
    }
  }
  return map;
}
