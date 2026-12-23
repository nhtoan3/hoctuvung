export type VocabStatus = 0 | 1 | 2;

export interface VocabItem {
  id: number;
  hanzi: string;
  pinyin: string;
  meaning: string;
  radicals: string;
  status: VocabStatus;
}

/** Loại bài học: danh sách từ vựng, bài khoá hội thoại hoặc ghi chú ngữ pháp. */
export type LessonKind = 'vocab' | 'dialogue' | 'note';

/** Mark định dạng được phép trong document ngữ pháp (whitelist, khớp backend). */
export type GrammarMarkType = 'bold' | 'italic' | 'underline' | 'strike' | 'code';

/** Node được phép trong document ngữ pháp (whitelist, khớp backend). */
export type GrammarNodeType =
  | 'doc'
  | 'paragraph'
  | 'text'
  | 'heading'
  | 'bulletList'
  | 'orderedList'
  | 'listItem'
  | 'blockquote'
  | 'codeBlock'
  | 'horizontalRule'
  | 'hardBreak';

/** Mark trong document ngữ pháp; attrs bị bỏ trống. */
export interface GrammarMark {
  type: GrammarMarkType;
}

/** Một node của document ngữ pháp (JSON whitelist, tương thích định dạng TipTap/ProseMirror cũ). */
export interface GrammarDocNode {
  type: GrammarNodeType;
  /** Chỉ `heading` giữ `level` (1–3). */
  attrs?: { level?: 1 | 2 | 3 };
  content?: GrammarDocNode[];
  text?: string;
  marks?: GrammarMark[];
}

/** Document ngữ pháp: node gốc luôn là `doc`. */
export interface GrammarDoc {
  type: 'doc';
  content: GrammarDocNode[];
}

/** Document ngữ pháp rỗng: một đoạn văn trống. */
export const EMPTY_GRAMMAR_DOC: GrammarDoc = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};

/** Một lượt nói trong bài hội thoại. */
export interface DialogueTurn {
  id: number;
  /** Nhãn người nói: A / B / Nhân viên... */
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

/** Câu hỏi do chủ bài định nghĩa cho bài hội thoại. */
export interface DialogueQuestion {
  id: number;
  type: DialogueQuestionType;
  prompt: string;
  options?: string[];
  /** index đáp án đúng (trắc nghiệm) hoặc chuỗi (điền khuyết / trả lời ngắn). */
  answer?: number[] | string[] | string;
  explanation?: string;
  rubric?: string;
  points?: number;
}

/** Nội dung jsonb của một bài hội thoại. */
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
  /** Mặc định 'vocab' khi API cũ không trả về. */
  kind?: LessonKind;
  /** Chỉ có với bài kind = 'dialogue'. */
  dialogue?: DialogueContent | null;
  /** Nội dung văn bản thuần của bài kind = 'note' (server sinh từ noteDoc). */
  noteText?: string;
  /** Document rich text của bài kind = 'note'. */
  noteDoc?: GrammarDoc;
  /** id của chủ bài học trong public.login_users. */
  ownerId?: string;
  isPublic?: boolean;
  /** id các tài khoản được chia sẻ riêng (không gồm chủ bài). */
  sharedWith?: string[];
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
  /** id các đoạn văn luyện đọc đang nằm trong folder (thứ tự thêm cũ → mới). */
  passageIds?: string[];
}

/** Tài khoản khác dùng trong hộp thoại chia sẻ bài học. */
export interface ShareUser {
  id: string;
  username: string;
  email: string;
}

/** Một bộ thủ trong thư viện dùng để phân tích từ vựng. */
export interface Radical {
  id: string;
  radical: string;
  variants: string;
  name: string;
  meaning: string;
}

/** Dòng bộ thủ đọc từ text / Excel / Word trước khi lưu. */
export interface ParsedRadicalRow {
  radical: string;
  variants: string;
  name: string;
  meaning: string;
}

/** Tài khoản trong login_users, dùng cho Admin manager. */
export interface ManagedUser {
  id: string;
  username: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ParsedVocabRow {
  hanzi: string;
  pinyin: string;
  meaning: string;
  radicals: string;
}

/** Kết quả phân tích AI cho một từ vựng khi nhập vào bài (pinyin + bộ thủ hệ thống). */
export interface VocabAnalysisResult {
  hanzi: string;
  pinyin: string;
  /** Chuỗi bộ thủ đã format `bộ <tên> (<chữ>), ...`; rỗng khi không phân tích được. */
  radicals: string;
}

/** Một phần cấu tạo của từ (chữ hoặc từ con) do AI phân tích. */
export interface VocabWordAnalysisPart {
  text: string;
  pinyin: string;
  meaning: string;
}

/** Một từ tương đồng (chung chữ Hán) gợi ý kèm lý do. */
export interface VocabWordAnalysisSimilar {
  hanzi: string;
  pinyin: string;
  meaning: string;
  /** true nếu từ này có trong bài đang phân tích (server xác định). */
  inLesson: boolean;
  reason: string;
}

/** Kết quả phân tích cấu tạo + từ tương đồng cho một từ vựng. */
export interface VocabWordAnalysis {
  hanzi: string;
  parts: VocabWordAnalysisPart[];
  explanation: string;
  similar: VocabWordAnalysisSimilar[];
}

/** Từ vựng tối giản dùng trong snapshot thư viện Phân tích. */
export interface VocabAnalysisWord {
  hanzi: string;
  pinyin: string;
  meaning: string;
}

/** Một từ đã chọn trong bài phân tích kèm kết quả AI (null = chưa phân tích). */
export interface VocabAnalysisEntry extends VocabAnalysisWord {
  analysis: VocabWordAnalysis | null;
}

/** Nguồn từ vựng của bài phân tích (một bài vocab + các item được chọn). */
export interface VocabAnalysisSource {
  ownerId: string;
  lessonId: string;
  itemIds: number[];
}

/** Tên bài nguồn tại thời điểm lưu bài phân tích. */
export interface VocabAnalysisSourceRef {
  ownerId: string;
  lessonId: string;
  lessonName: string;
}

/** Folder phân tích từ vựng của một user. */
export interface VocabAnalysisFolder {
  id: string;
  name: string;
  createdAt: number;
}

/** Metadata một bài phân tích trong thư viện (không kèm entries). */
export interface VocabAnalysisSet {
  id: string;
  folderId: string | null;
  name: string;
  model: string;
  sources: VocabAnalysisSource[];
  sourceRefs: VocabAnalysisSourceRef[];
  wordCount: number;
  analyzedCount: number;
  generatedModel: string;
  generatedAt?: string;
  createdAt: number;
  updatedAt?: string;
}

/** Chi tiết bài phân tích kèm snapshot kết quả đã lưu. */
export interface VocabAnalysisSetDetail extends VocabAnalysisSet {
  entries: VocabAnalysisEntry[];
}

export type UserRole = 'user' | 'admin';

/** Tài khoản đăng nhập, lưu trong bảng public.login_users. */
export interface AuthUser {
  id: string;
  username: string;
  email: string;
  role: UserRole;
}

export type AudioMode = 0 | 1 | 2; // 0: Tự động, 1: Offline, 2: Online
export type AppTab =
  | 'table'
  | 'flashcard'
  | 'quiz'
  | 'mixedQuiz'
  | 'dialogue'
  | 'dialogueEdit'
  | 'dialogueQuestions'
  | 'note'
  | 'reading';
export type QuizMode = 'hanzi-to-meaning' | 'audio-to-hanzi' | 'meaning-to-hanzi' | 'mix';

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
  score: number;
  maxScore: number;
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

/** Một bài nguồn của đoạn văn luyện đọc (đoạn có thể gộp nhiều bài). */
export interface ReadingSourceRef {
  ownerId: string;
  lessonId: string;
  lessonName?: string;
}

/** Nguồn chọn từ để sinh đoạn văn đa bài. */
export interface ReadingGenerateSource {
  ownerId: string;
  lessonId: string;
  itemIds: number[];
}

/** Một model Gemini free chọn được để sinh đoạn văn (từ API /reading-passages/models). */
export interface ReadingModelOption {
  id: string;
  label: string;
  description?: string;
}

/** Một lượt hội thoại Chat AI (đợt 1 chỉ giữ trong phiên app, không lưu DB). */
export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

/** Một câu hỏi kiểm tra hiểu đoạn văn sinh kèm (lưu snapshot cùng đoạn văn). */
export interface ReadingQuestion {
  /** Câu hỏi bằng tiếng Trung (đoạn cũ có thể là tiếng Việt). */
  question: string;
  /** Đáp án chuẩn bằng tiếng Trung — chỉ dùng ở backend để chấm, UI không hiện trước khi chấm. */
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
  percent: number;
  results: ReadingGradeResultItem[];
  /** Model thực tế đã chấm (có thể là dự phòng). */
  model: string;
}

/** Một lượt làm câu hỏi đoạn văn đã lưu (hiển thị lại lần làm gần nhất). */
export interface ReadingPassageAttempt {
  id: string;
  passageId: string;
  score: number | null;
  answers: string[];
  detail: ReadingGradeResult | null;
  createdAt: string;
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
  /** Câu hỏi kiểm tra hiểu đoạn văn (đoạn cũ có thể rỗng). */
  questions: ReadingQuestion[];
  /** Công khai cho mọi người kể cả khách (hiện ở Trang chủ). */
  isPublic: boolean;
  /** Chỉ có khi xem đoạn của chính mình. */
  sharedWith?: string[];
  authorName?: string;
  /**
   * Model thực tế đã sinh đoạn văn này — chỉ gắn ở phiên vừa tạo để hiển thị,
   * không lưu trong DB nên mở lại lịch sử sẽ không có.
   */
  generatedByModel?: string;
  createdAt: string;
  updatedAt: string;
}

/** Các dạng câu hỏi của một bài quiz tổng hợp. */
export type QuizQuestionType = 'mcq' | 'ordering' | 'translation' | 'reading';

/** Hình thức của một lượt quiz tổng hợp: một dạng hoặc 'mixed' khi trộn nhiều dạng. */
export type QuizSessionMode = QuizQuestionType | 'mixed';

/** Hướng hỏi của câu trắc nghiệm/dịch: hiện Hán tự hỏi nghĩa, hoặc hiện nghĩa hỏi Hán tự. */
export type QuizDirection = 'hanzi-to-meaning' | 'meaning-to-hanzi';

/** Từ đích của một câu sắp xếp (hiện nghĩa gợi ý khi làm, dùng để xem lại). */
export interface QuizTargetWord {
  hanzi: string;
  pinyin: string;
  meaning: string;
}

/**
 * Một câu trong lượt quiz tổng hợp. Lượt chưa nộp không kèm đáp án chuẩn
 * (`correctIndex`, `tokens`, `sentence`, `answer*`, `referenceAnswer` bị server ẩn).
 */
export interface QuizQuestion {
  id: number;
  type: QuizQuestionType;
  direction?: QuizDirection;
  prompt?: string;
  /** Translation (và mcq cũ trong snapshot): pinyin của chữ Hán cần chọn/dịch. */
  promptPinyin?: string;
  options?: string[];
  correctIndex?: number;
  answerHanzi?: string;
  /** Translation (và mcq cũ trong snapshot): pinyin của đáp án. */
  answerPinyin?: string;
  answerMeaning?: string;
  sentence?: string;
  pinyin?: string;
  meaning?: string;
  tokens?: string[];
  pieces?: string[];
  targetWord?: QuizTargetWord;
  /** Reading: đáp án chuẩn của câu hỏi đọc hiểu (chỉ có khi đã nộp). */
  referenceAnswer?: string;
}

/** Kết quả chấm một câu quiz tổng hợp. */
export interface QuizGradeResultItem {
  index: number;
  correct: boolean;
  /** MCQ: index đáp án đúng; ordering: mảng miếng ghép; tự luận/đọc hiểu: đáp án chuẩn dạng chữ. */
  correctAnswer: number | string[] | string | null;
  /** Tự luận/đọc hiểu: nhận xét ngắn của AI. */
  feedback?: string;
}

/** Snapshot đoạn văn đọc hiểu gắn với một lượt quiz (không kèm đáp án câu hỏi). */
export interface QuizReadingPassage {
  id: string;
  title: string;
  titleMeaning: string;
  sourceWords: ReadingSourceWord[];
  sentences: ReadingSentence[];
}

/** Kết quả chấm toàn bộ lượt quiz tổng hợp. */
export interface QuizGradeResult {
  score: number;
  total: number;
  percent: number;
  results: QuizGradeResultItem[];
  poolSize: number;
  model: string;
}

/** Một lượt quiz tổng hợp (đang làm hoặc đã nộp, xem lại từ lịch sử). */
export interface QuizSession {
  id: string;
  userId: string;
  mode: QuizSessionMode;
  requestedCount: number;
  questionCount: number;
  questions: QuizQuestion[];
  answers: unknown[] | null;
  score: number | null;
  detail: QuizGradeResult | null;
  model: string;
  /** Bài quiz nguồn (nếu lượt được tạo từ một bài quiz đã lưu). */
  quizSetId?: string;
  quizSetName?: string;
  /** Đoạn văn đọc hiểu của lượt (khi bài quiz có dạng đọc hiểu). */
  readingPassage?: QuizReadingPassage | null;
  createdAt: string;
  submittedAt: string | null;
}

/** Metadata một lượt đã nộp cho danh sách lịch sử. */
export interface QuizAttemptSummary {
  id: string;
  mode: QuizSessionMode;
  requestedCount: number;
  questionCount: number;
  score: number | null;
  model: string;
  quizSetId?: string;
  quizSetName?: string;
  createdAt: string;
  submittedAt: string | null;
}

/** Folder chứa các bài quiz tổng hợp của một user. */
export interface QuizFolder {
  id: string;
  name: string;
  createdAt: number;
}

/** Một bài quiz lưu sẵn cấu hình trong thư viện quiz (thuộc tối đa một folder). */
export interface QuizSet {
  id: string;
  folderId: string | null;
  name: string;
  types: QuizQuestionType[];
  questionCount: number;
  model: string;
  /** true khi bộ câu hỏi đã được soạn sẵn và lưu trong bảng quiz_sets. */
  hasQuestions?: boolean;
  /** Số câu hỏi thực tế đã soạn sẵn (0 khi chưa soạn). */
  generatedQuestionCount?: number;
  generatedAt?: string;
  createdAt: number;
  updatedAt?: string;
}

// ============================================================
// Tìm kiếm toàn hệ thống
// ============================================================

/** Một bài học khớp từ khoá (theo tên bài). */
export interface SearchLessonHit {
  ownerId: string;
  lessonId: string;
  name: string;
  kind: LessonKind;
  itemCount: number;
  isPublic: boolean;
  /** Tên chủ bài; rỗng khi là bài của chính người xem. */
  authorName: string;
  /** true khi bài thuộc về người đang tìm. */
  isOwn: boolean;
}

/** Một từ vựng trong bài khớp từ khoá. */
export interface SearchWordHit {
  ownerId: string;
  lessonId: string;
  lessonName: string;
  hanzi: string;
  pinyin: string;
  meaning: string;
  isOwn: boolean;
}

/** Một lượt hội thoại khớp từ khoá. */
export interface SearchDialogueHit {
  ownerId: string;
  lessonId: string;
  lessonName: string;
  speaker: string;
  hanzi: string;
  pinyin: string;
  meaning: string;
  isOwn: boolean;
}

/** Một đoạn văn luyện đọc khớp từ khoá. */
export interface SearchPassageHit {
  id: string;
  title: string;
  titleMeaning: string;
  /** Câu gần nhất chứa từ khoá (đã cắt ngắn) để xem trước. */
  snippet: string;
  isPublic: boolean;
  authorName: string;
}

/** Một folder khớp từ khoá (chỉ folder của người đang tìm). */
export interface SearchFolderHit {
  id: string;
  name: string;
  lessonCount: number;
  passageCount: number;
}

export interface GlobalSearchGroups {
  lessons: SearchLessonHit[];
  words: SearchWordHit[];
  dialogue: SearchDialogueHit[];
  passages: SearchPassageHit[];
  folders: SearchFolderHit[];
}

export interface GlobalSearchCounts {
  lessons: number;
  words: number;
  dialogue: number;
  passages: number;
  folders: number;
}

export interface GlobalSearchResult {
  query: string;
  groups: GlobalSearchGroups;
  counts: GlobalSearchCounts;
  /** true khi còn kết quả khớp ngoài số lượng đã trả về. */
  truncated: boolean;
}
