export type VocabStatus = 0 | 1 | 2;

export interface VocabItem {
  id: number;
  hanzi: string;
  pinyin: string;
  meaning: string;
  radicals: string;
  status: VocabStatus;
}

export interface Lesson {
  id: string;
  name: string;
  createdAt: number;
  items: VocabItem[];
  ownerId?: string;
  isPublic?: boolean;
  /** id các tài khoản được chia sẻ riêng (không gồm chủ bài). */
  sharedWith?: string[];
  /** Tên đăng nhập của chủ bài, dùng cho widget ở Trang chủ. */
  authorName?: string;
}

/** Tham chiếu tới một bài học (bài của mình hoặc bài được chia sẻ). */
export interface LessonRef {
  ownerId: string;
  lessonId: string;
}

/** Folder lưu trữ bài học trong màn hình "Bài học của tôi". */
export interface LessonFolder {
  id: string;
  name: string;
  createdAt: number;
  items: LessonRef[];
}

/** Tài khoản khác dùng trong hộp thoại chia sẻ bài học. */
export interface ShareUser {
  id: string;
  username: string;
  email: string;
}

/** Một bộ thủ trong thư viện do admin quản lý. */
export interface Radical {
  id: string;
  radical: string;
  variants: string;
  name: string;
  meaning: string;
}

/** Tài khoản trong login_users, dùng cho màn hình Admin manager. */
export interface ManagedUser {
  id: string;
  username: string;
  email: string;
  role: 'user' | 'admin';
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type UserRole = 'user' | 'admin';

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  role: UserRole;
}

export interface AdminOverview {
  totalUsers: number;
  totalLessons: number;
  publicLessons: number;
  lessonsThisMonth: number;
}

export interface AdminStatsPoint {
  periodStart: string;
  lessons: number;
  publicLessons: number;
  users: number;
}

export interface AdminReportRow {
  username: string;
  email: string;
  lessonId: string;
  lessonName: string;
  createdOn: string;
  isPublic: boolean;
  itemCount: number;
  totalCount: number;
}
