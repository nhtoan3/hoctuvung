export type VocabStatus = 0 | 1 | 2;

export interface VocabItem {
  id: number;
  hanzi: string;
  pinyin: string;
  meaning: string;
  radicals: string;
  status: VocabStatus;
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

export type LessonKind = 'vocab' | 'dialogue' | 'note';

/** Mark định dạng được phép trong document ngữ pháp (whitelist). */
export type GrammarMarkType = 'bold' | 'italic' | 'underline' | 'strike' | 'code';

/** Node được phép trong document ngữ pháp (whitelist). */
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

/** Mark trong document ngữ pháp; attrs luôn bị bỏ trống. */
export interface GrammarMark {
  type: GrammarMarkType;
}

/** Một node của document ngữ pháp (JSON whitelist, tương thích định dạng TipTap/ProseMirror cũ). */
export interface GrammarDocNode {
  type: GrammarNodeType;
  /** Chỉ `heading` giữ `level` (1–3); mọi attr khác bị loại bỏ. */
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
  /** Nội dung văn bản thuần của bài kind = 'note' (server sinh từ noteDoc). */
  noteText?: string;
  /** Document rich text của bài kind = 'note'. */
  noteDoc?: GrammarDoc;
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
  /** id các đoạn văn luyện đọc đang nằm trong folder (thứ tự thêm cũ → mới). */
  passageIds?: string[];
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

/** Các dạng câu hỏi của một bài quiz tổng hợp. */
export type QuizQuestionType = 'mcq' | 'ordering' | 'translation' | 'reading';

/** Hình thức lưu trên lượt quiz: một dạng hoặc 'mixed' khi bài quiz trộn nhiều dạng. */
export type QuizSessionMode = QuizQuestionType | 'mixed';

/** Hướng hỏi của câu trắc nghiệm/dịch: hiện Hán tự hỏi nghĩa, hoặc hiện nghĩa hỏi Hán tự. */
export type QuizDirection = 'hanzi-to-meaning' | 'meaning-to-hanzi';

/** Từ đích của một câu sắp xếp (để hiện nghĩa gợi ý và xem lại). */
export interface QuizTargetWord {
  hanzi: string;
  pinyin: string;
  meaning: string;
}

/**
 * Một câu trong snapshot của lượt quiz tổng hợp (lưu trong quiz_attempts.questions).
 * Với lượt chưa nộp, API trả bản đã ẩn đáp án: bỏ `correctIndex` và `tokens`.
 */
export interface QuizQuestion {
  id: number;
  type: QuizQuestionType;
  /** MCQ/translation: chiều hỏi (trộn hai hướng trong cùng lượt). */
  direction?: QuizDirection;
  /** MCQ/translation/reading: nội dung hiển thị (Hán tự, nghĩa hoặc câu hỏi đọc hiểu). */
  prompt?: string;
  /** Translation (và mcq cũ trong snapshot): pinyin của chữ Hán cần chọn/dịch. */
  promptPinyin?: string;
  /** MCQ: 4 lựa chọn hiển thị (nghĩa nếu hỏi Hán→Nghĩa, Hán tự nếu hỏi Nghĩa→Hán). */
  options?: string[];
  /** MCQ: index đáp án đúng trong `options` (chỉ server giữ khi chưa nộp). */
  correctIndex?: number;
  /** MCQ/translation: Hán tự của đáp án (ẩn với translation khi chưa nộp). */
  answerHanzi?: string;
  /** Translation (và mcq cũ trong snapshot): pinyin của đáp án. */
  answerPinyin?: string;
  /** MCQ/translation: nghĩa tiếng Việt của đáp án. */
  answerMeaning?: string;
  /** Ordering: câu Hán tự đúng (AI biên quanh từ đích). */
  sentence?: string;
  /** Ordering: pinyin của cả câu. */
  pinyin?: string;
  /** Ordering/reading passage: nghĩa tiếng Việt của cả câu. */
  meaning?: string;
  /** Ordering: các miếng ghép theo thứ tự đúng (chỉ server giữ khi chưa nộp). */
  tokens?: string[];
  /** Ordering: các miếng ghép đã xáo trộn gửi cho user để xếp lại. */
  pieces?: string[];
  /** Ordering: từ đích và nghĩa của từ đích (gợi ý khi làm bài). */
  targetWord?: QuizTargetWord;
  /** Reading: đáp án chuẩn của câu hỏi đọc hiểu (chỉ server giữ khi chưa nộp). */
  referenceAnswer?: string;
}

/** Kết quả chấm một câu quiz tổng hợp. */
export interface QuizGradeResultItem {
  index: number;
  correct: boolean;
  /** MCQ: index đáp án đúng; ordering: các miếng ghép đúng; translation/reading: đáp án chuẩn dạng chữ. */
  correctAnswer: number | string[] | string | null;
  /** Translation/reading: nhận xét ngắn của AI. */
  feedback?: string;
}

/** Snapshot đoạn văn đọc hiểu gắn với một lượt quiz (không lưu đáp án câu hỏi ở đây). */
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
  /** Điểm phần trăm 0..100. */
  percent: number;
  results: QuizGradeResultItem[];
  /** Số từ khác nhau trong kho từ của user tại thời điểm tạo lượt. */
  poolSize: number;
  /** Model Gemini thực tế khi lượt có phần dùng AI ('' nếu thuần trắc nghiệm). */
  model: string;
}

/** Một lượt quiz tổng hợp đã lưu trong quiz_attempts. */
export interface QuizSession {
  id: string;
  userId: string;
  mode: QuizSessionMode;
  requestedCount: number;
  /** Số câu thực tế của lượt (có thể nhỏ hơn requestedCount khi kho từ ít). */
  questionCount: number;
  questions: QuizQuestion[];
  /** Câu trả lời theo thứ tự câu; null khi chưa nộp. */
  answers: unknown[] | null;
  /** Điểm phần trăm; null khi chưa nộp. */
  score: number | null;
  detail: QuizGradeResult | null;
  /** Model Gemini thực tế khi có phần dùng AI ('' nếu thuần trắc nghiệm). */
  model: string;
  /** Bài quiz nguồn (nếu lượt được tạo từ một bài quiz đã lưu). */
  quizSetId?: string;
  quizSetName?: string;
  /** Đoạn văn đọc hiểu của lượt (chỉ có khi bài quiz chọn dạng đọc hiểu). */
  readingPassage?: QuizReadingPassage | null;
  createdAt: string;
  submittedAt: string | null;
}

/** Metadata một lượt đã nộp cho danh sách lịch sử (không kèm câu hỏi chi tiết). */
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

/** Một bài quiz lưu sẵn trong thư viện quiz (thuộc tối đa một folder). */
export interface QuizSet {
  id: string;
  folderId: string | null;
  name: string;
  types: QuizQuestionType[];
  questionCount: number;
  model: string;
  /** true khi bộ câu hỏi đã được soạn sẵn và lưu trong bảng quiz_sets. */
  hasQuestions: boolean;
  /** Số câu hỏi thực tế đã soạn sẵn (0 khi chưa soạn). */
  generatedQuestionCount: number;
  /** Thời điểm soạn xong bộ câu hỏi (nếu đã soạn). */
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
  /** true khi bài thuộc về người đang tìm (điều hướng vào màn hình sửa được). */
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
