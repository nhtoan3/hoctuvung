export type VocabStatus = 0 | 1 | 2;

export interface VocabItem {
  id: number;
  hanzi: string;
  pinyin: string;
  meaning: string;
  radicals: string;
  status: VocabStatus;
}

export type LessonKind = 'vocab' | 'dialogue';

export interface DialogueTurn {
  id: number;
  speaker: string;
  hanzi: string;
  pinyin: string;
  meaning: string;
  audioUrl?: string | null;
}

export type DialogueQuestionType =
  | 'single_choice'
  | 'multi_choice'
  | 'true_false'
  | 'fill_blank'
  | 'ordering'
  | 'short_answer';

export interface DialogueQuestion {
  id: number;
  type: DialogueQuestionType;
  prompt: string;
  options?: string[];
  answer?: number[] | string[] | string;
  explanation?: string;
  rubric?: string;
  points?: number;
}

export interface DialogueContent {
  title?: string;
  scenario?: string;
  level?: string;
  audioUrl?: string | null;
  turns: DialogueTurn[];
  questions: DialogueQuestion[];
}

export interface Lesson {
  id: string;
  name: string;
  createdAt: number;
  items: VocabItem[];
  /** Mặc định 'vocab' khi dữ liệu cũ không có. */
  kind?: LessonKind;
  dialogue?: DialogueContent | null;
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

/** Kết quả chấm một câu hỏi. */
export interface QuestionGradeResult {
  questionId: number;
  type: DialogueQuestionType;
  /** false với short_answer (chấm AI ở Phase C). */
  graded: boolean;
  correct: boolean | null;
  awarded: number;
  maxPoints: number;
  correctAnswer?: number[] | string[] | string | null;
  feedback?: string;
}

/** Kết quả chấm toàn bộ lượt làm bài. */
export interface AttemptResult {
  /** Điểm đạt được (theo thang điểm của các câu chấm được). */
  score: number;
  maxScore: number;
  /** Điểm phần trăm 0..100. */
  percent: number;
  results: QuestionGradeResult[];
}

/** Một lượt làm bài đã lưu trong dialogue_attempts. */
export interface DialogueAttempt {
  id: string;
  ownerId: string;
  lessonId: string;
  kind: 'pronunciation' | 'questions';
  score: number | null;
  payload: unknown;
  detail: unknown;
  createdAt: string;
}

/** Một câu trong đoạn văn luyện đọc. */
export interface ReadingSentence {
  hanzi: string;
  pinyin: string;
  meaning: string;
}

/** Từ vựng nguồn đã dùng để sinh đoạn văn. */
export interface ReadingSourceWord {
  hanzi: string;
  pinyin: string;
  meaning: string;
}

/** Một câu hỏi kiểm tra hiểu đoạn văn (sinh kèm đoạn văn, lưu snapshot cùng đoạn). */
export interface ReadingQuestion {
  /** Câu hỏi bằng tiếng Trung về nội dung đoạn văn (đoạn cũ có thể là tiếng Việt). */
  question: string;
  /** Đáp án chuẩn ngắn gọn bằng tiếng Trung để AI đối chiếu khi chấm (đoạn cũ có thể là tiếng Việt). */
  answer: string;
}

/** Kết quả AI chấm một câu trả lời trong đoạn văn luyện đọc. */
export interface ReadingGradeResultItem {
  index: number;
  correct: boolean;
  feedback: string;
  correctAnswer: string;
}

/** Kết quả AI chấm toàn bộ câu trả lời của một đoạn văn. */
export interface ReadingGradeResult {
  score: number;
  total: number;
  /** Điểm phần trăm 0..100. */
  percent: number;
  results: ReadingGradeResultItem[];
  /** Model thực tế đã chấm (có thể là dự phòng). */
  model: string;
}

/** Một lượt làm câu hỏi đoạn văn đã lưu trong reading_passage_attempts. */
export interface ReadingPassageAttempt {
  id: string;
  passageId: string;
  score: number | null;
  answers: string[];
  detail: ReadingGradeResult | null;
  createdAt: string;
}

/** Một bài nguồn của đoạn văn luyện đọc (đoạn có thể gộp nhiều bài). */
export interface ReadingSourceRef {
  ownerId: string;
  lessonId: string;
  /** Tên bài tại thời điểm sinh; có thể rỗng nếu không tra được. */
  lessonName?: string;
}

/** Đoạn văn luyện đọc đã lưu trong reading_passages. */
export interface ReadingPassage {
  id: string;
  /** Người tạo đoạn văn. */
  userId: string;
  /** Các bài nguồn của đoạn (≥ 1 phần tử). */
  sourceRefs: ReadingSourceRef[];
  title: string;
  titleMeaning: string;
  sourceWords: ReadingSourceWord[];
  sentences: ReadingSentence[];
  /** Câu hỏi kiểm tra hiểu đoạn văn sinh kèm (đoạn cũ có thể rỗng). */
  questions: ReadingQuestion[];
  /** Công khai cho mọi người kể cả khách (hiện ở Trang chủ). */
  isPublic: boolean;
  /**
   * id các tài khoản được chia sẻ riêng. Chỉ trả cho chủ sở hữu —
   * API strip với mọi trường hợp còn lại.
   */
  sharedWith?: string[];
  /** Tên tác giả (giải quyết từ login_users); chỉ có khi xem của người khác. */
  authorName?: string;
  createdAt: string;
  updatedAt: string;
}

/** Một lượt hội thoại Chat AI (chỉ giữ trong phiên app đợt 1, không lưu DB). */
export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}
