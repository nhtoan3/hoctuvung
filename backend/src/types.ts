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
