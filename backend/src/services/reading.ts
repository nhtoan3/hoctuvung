import { GEMINI_API_KEY, GEMINI_MODEL } from '../config.js';
import { ApiError } from '../errors.js';
import {
  ReadingGradeResult,
  ReadingQuestion,
  ReadingSentence,
  ReadingSourceWord,
} from '../types.js';

/** Số từ tối thiểu / tối đa mỗi lần sinh đoạn văn. */
export const MIN_READING_ITEMS = 3;
export const MAX_READING_ITEMS = 120;
/** Số câu hỏi kiểm tra hiểu sinh kèm mỗi đoạn văn. */
export const READING_QUESTION_COUNT = 5;
/** Độ dài tối đa của mô tả ngữ cảnh người dùng gửi kèm khi sinh đoạn văn. */
export const MAX_READING_CONTEXT_LENGTH = 200;

const GEMINI_TIMEOUT_MS = 30000;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_PER_WINDOW = 8;
const MAX_SENTENCES = 20;
/** Chế độ đoạn dài (tạo từ Quiz tổng hợp): tối đa 300 từ nguồn trong prompt và 300 chữ Hán thân đoạn. */
export const MAX_LONG_READING_WORDS = 300;
export const MAX_LONG_READING_CHARS = 300;
/** Tổng thời gian tối đa cho cả chuỗi model dự phòng trong một lần sinh. */
const GENERATION_DEADLINE_MS = 90000;

/** Một model Gemini có free tier mà người dùng có thể chọn để sinh đoạn văn. */
export interface FreeGeminiModel {
  id: string;
  label: string;
  description: string;
}

/**
 * Các model có hạng mục free trên Gemini API (kiểm chứng 12/2026).
 * Thứ tự mặc định: flash-lite nhanh + quota lớn trước, các Flash mạnh hơn sau,
 * cuối cùng là bản cũ (chỉ còn với project đã dùng trước đây — chuỗi dự phòng
 * sẽ tự bỏ qua nếu project không có quyền dùng).
 */
export const FREE_GEMINI_MODELS: FreeGeminiModel[] = [
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    description: 'Nhanh, quota free lớn — hợp sinh đoạn văn ngắn',
  },
  {
    id: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    description: 'Flash mới nhất cho project mới, viết tự nhiên hơn',
  },
  {
    id: 'gemini-3.6-flash',
    label: 'Gemini 3.6 Flash',
    description: 'Thế hệ Flash trước, quota riêng',
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash-Lite',
    description: 'Nhẹ và nhanh, quota riêng',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    description: 'Model free mạnh nhất hiện tại',
  },
  {
    id: 'gemini-2.5-flash-lite',
    label: 'Gemini 2.5 Flash-Lite',
    description: 'Bản cũ — chỉ còn với project đã dùng trước đây',
  },
];

/** Danh sách model gửi cho frontend: luôn gồm model mặc định của máy chủ. */
export function listReadingModels(): { models: FreeGeminiModel[]; defaultModel: string } {
  const models = [...FREE_GEMINI_MODELS];
  if (GEMINI_MODEL && !models.some((model) => model.id === GEMINI_MODEL)) {
    models.unshift({
      id: GEMINI_MODEL,
      label: GEMINI_MODEL,
      description: 'Model mặc định cấu hình trên máy chủ (GEMINI_MODEL)',
    });
  }
  return { models, defaultModel: GEMINI_MODEL };
}

/** Model người dùng gửi lên chỉ hợp lệ khi nằm trong danh sách free hoặc là mặc định máy chủ. */
export function isAllowedReadingModel(model: string): boolean {
  const id = model.trim();
  return Boolean(id) && (id === GEMINI_MODEL || FREE_GEMINI_MODELS.some((m) => m.id === id));
}

/** Model AI người dùng chọn (bỏ trống = mặc định máy chủ); chỉ chấp nhận model free trong danh sách. */
export function parseReadingModel(raw: unknown): string {
  const model = (typeof raw === 'string' ? raw : '').trim();
  if (model && !isAllowedReadingModel(model)) {
    throw new ApiError(400, 'Model AI không hợp lệ. Hãy chọn một model trong danh sách.');
  }
  return model;
}

/**
 * Chuỗi thử model cho một lần sinh: model người dùng chọn trước,
 * rồi model mặc định của máy chủ, rồi lần lượt các model free còn lại.
 */
export function resolveReadingModelChain(preferredModel?: string): string[] {
  const chain = [preferredModel?.trim() || '', GEMINI_MODEL, ...FREE_GEMINI_MODELS.map((m) => m.id)];
  return [...new Set(chain.filter(Boolean))];
}

/** userId -> các mốc thời gian sinh đoạn văn gần đây (chống lạm dụng chi phí AI). */
const generationLog = new Map<string, number[]>();

/** userId -> các mốc thời gian chấm bài gần đây (tách khỏi lượt sinh đoạn văn). */
const gradingLog = new Map<string, number[]>();
const GRADING_MAX_PER_WINDOW = 12;

/** Cho phép tối đa 8 lần sinh đoạn văn / 10 phút / tài khoản. */
export function allowReadingGeneration(userId: string): boolean {
  const now = Date.now();
  const recent = (generationLog.get(userId) || []).filter(
    (time) => now - time < RATE_WINDOW_MS
  );
  if (recent.length >= RATE_MAX_PER_WINDOW) {
    generationLog.set(userId, recent);
    return false;
  }
  recent.push(now);
  generationLog.set(userId, recent);

  // Dọn tài khoản không còn hoạt động để map không phình mãi.
  if (generationLog.size > 500) {
    for (const [key, times] of generationLog) {
      if (times.every((time) => now - time >= RATE_WINDOW_MS)) generationLog.delete(key);
    }
  }
  return true;
}

/** Cho phép tối đa 12 lần chấm câu hỏi đoạn văn / 10 phút / tài khoản. */
export function allowReadingGrading(userId: string): boolean {
  const now = Date.now();
  const recent = (gradingLog.get(userId) || []).filter(
    (time) => now - time < RATE_WINDOW_MS
  );
  if (recent.length >= GRADING_MAX_PER_WINDOW) {
    gradingLog.set(userId, recent);
    return false;
  }
  recent.push(now);
  gradingLog.set(userId, recent);

  if (gradingLog.size > 500) {
    for (const [key, times] of gradingLog) {
      if (times.every((time) => now - time >= RATE_WINDOW_MS)) gradingLog.delete(key);
    }
  }
  return true;
}

function clamp(value: unknown, maxLength: number): string {
  return String(value ?? '')
    .trim()
    .slice(0, maxLength);
}

function normalizeSentence(raw: unknown): ReadingSentence | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  const hanzi = clamp(source.hanzi, 200);
  if (!hanzi) return null;
  return {
    hanzi,
    pinyin: clamp(source.pinyin, 300),
    meaning: clamp(source.meaning, 500),
  };
}

/** Câu hỏi + đáp án kiểm tra hiểu đều bằng tiếng Trung (phải chứa chữ Hán). */
function hasChineseChar(value: string): boolean {
  return /[\u3400-\u9fff]/.test(value);
}

/**
 * Chữ Hán ngữ pháp tối thiểu được phép dùng trong đoạn văn/câu hỏi dù không nằm
 * trong từ đã chọn: đại từ, trợ từ & cấu trúc câu, liên từ, phó từ mức độ/thời
 * gian, từ hỏi, lượng từ và số đếm cơ bản. Đây là từ nối câu, KHÔNG phải từ vựng
 * nội dung — danh từ/động từ/tính từ/địa danh/tên riêng mới vẫn bị chặn bởi
 * hậu kiểm theo tập chữ của các từ đã chọn (xem buildAllowedReadingChars).
 */
const READING_GRAMMAR_CHARS =
  '我你您他她它我们你们他们她们它们自己' +
  '这那这些那些这里那里这儿那儿哪里哪儿' +
  '什么谁哪个哪些怎么怎样为什么为何多少几多' +
  '吗呢吧啊呀哦嗯请谢谢' +
  '的了着过得地在是不没有有' +
  '很也都还又就才再只太真更最非常特别' +
  '刚正在已经将常一直总是常常有时' +
  '和跟与同或或者从到离向往朝对对于关于给把被让用以因为所以但是可是如果那么然后后来于是接着' +
  '会能可以应该要想愿敢肯需要必须比一起' +
  '里外上下前后中间个只本张条件' +
  '一二三四五六七八九十两';

/** Dạng chữ liệt kê trong prompt để model biết chính xác các từ nối câu được phép dùng. */
const READING_GRAMMAR_WORDS_FOR_PROMPT =
  '我们、你们、他们、她们、它们、这、那、这里、那里、什么、谁、怎么、为什么、哪里、多少、几、吗、呢、吧、的、了、着、过、在、是、不、没有、很、也、都、还、又、就、才、再、只、太、真、更、最、和、跟、与、从、到、对、给、把、被、让、用、因为、所以、但是、可是、如果、那么、然后、已经、正在、会、能、可以、应该、要、想、请、个、只、本、张、条、件、里、外、上下、前后、中间、一起';

/**
 * Tập chữ được phép xuất hiện trong hanzi/title/câu hỏi/đáp án của một đoạn văn:
 * mọi chữ cấu thành các từ đã chọn + từ ngữ pháp tối thiểu ở trên. Chữ nào ngoài
 * tập này đều bị coi là "từ vựng chưa học" do model tự thêm vào.
 */
export function buildAllowedReadingChars(words: ReadingSourceWord[]): Set<string> {
  const allowed = new Set<string>([...READING_GRAMMAR_CHARS]);
  for (const word of words) {
    for (const char of word.hanzi || '') allowed.add(char);
  }
  return allowed;
}

/**
 * Các chữ ngoài phạm vi trong một đoạn chữ Hán (duy nhất, theo thứ tự xuất hiện).
 * Chỉ xét chữ Hán và chữ Latin/số dạng chữ; dấu câu, khoảng trắng và chữ số Ả Rập bỏ qua.
 */
export function findOutOfScopeChars(text: string, allowedChars: Set<string>): string[] {
  const offenders: string[] = [];
  for (const char of text) {
    if (!/[\u3400-\u9fffA-Za-z]/.test(char)) continue;
    if (!allowedChars.has(char) && !offenders.includes(char)) offenders.push(char);
  }
  return offenders;
}

function normalizeQuestion(
  raw: unknown,
  allowedChars?: Set<string>
): ReadingQuestion | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  const question = clamp(source.question, 300);
  const answer = clamp(source.answer, 300);
  // Chỉ giữ câu hỏi/đáp án tiếng Trung; model lỡ trả tiếng Việt thì bỏ câu đó
  // thay vì lưu snapshot tiếng Việt vào đoạn văn.
  if (!question || !answer || !hasChineseChar(question) || !hasChineseChar(answer)) return null;
  // Câu hỏi/đáp án cũng phải nằm trong phạm vi từ đã chọn (+ từ ngữ pháp tối thiểu).
  if (
    allowedChars &&
    (findOutOfScopeChars(question, allowedChars).length > 0 ||
      findOutOfScopeChars(answer, allowedChars).length > 0)
  ) {
    return null;
  }
  return { question, answer };
}

/**
 * Gọi Gemini theo chuỗi model dự phòng và trả văn bản thô + model đã dùng.
 * Thử lần lượt: model đã chọn → mặc định máy chủ → các model free còn lại.
 * Model lỗi 404/429/5xx bị bỏ qua (model đầu chuỗi được thử lại 1 lần khi lỗi tạm thời);
 * lỗi cấu hình 400/401/403 dừng ngay vì đổi model không cứu được.
 * Mặc định JSON mode (`responseMimeType: 'application/json'`) như các luồng
 * sinh/chấm đoạn văn; chat truyền `responseMimeType: 'text/plain'` + `contents`
 * nhiều lượt hội thoại + `systemInstruction` riêng ở server.
 */
export async function callGeminiText(input: {
  /** Prompt một lượt (dùng khi không truyền `contents`). */
  prompt?: string;
  /** Hội thoại nhiều lượt dạng Gemini: role `user`/`model`, mỗi lượt một `parts`. */
  contents?: { role: string; parts: { text: string }[] }[];
  systemInstruction?: string;
  model?: string;
  temperature?: number;
  maxOutputTokens?: number;
  /** Mặc định `application/json`; truyền `text/plain` để nhận văn bản thuần. */
  responseMimeType?: string;
  /** Hạn tổng cho cả chuỗi model (mặc định 90 giây). */
  deadlineMs?: number;
  failureLabel: string;
}): Promise<{ raw: string; model: string }> {
  if (!GEMINI_API_KEY) {
    throw new ApiError(503, 'Máy chủ chưa cấu hình GEMINI_API_KEY nên chưa dùng được AI.');
  }

  const chain = resolveReadingModelChain(input.model);
  const RETRYABLE_STATUS = [408, 429, 500, 502, 503, 504];
  const deadlineMs = input.deadlineMs ?? GENERATION_DEADLINE_MS;
  const startedAt = Date.now();
  let raw = '';
  let usedModel = '';
  let lastError = '';

  outer: for (let modelIndex = 0; modelIndex < chain.length; modelIndex += 1) {
    const modelName = chain[modelIndex];
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      modelName
    )}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
    const maxAttempts = modelIndex === 0 ? 2 : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (modelIndex > 0 && Date.now() - startedAt > deadlineMs) break outer;
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
          body: JSON.stringify({
            ...(input.systemInstruction
              ? { systemInstruction: { parts: [{ text: input.systemInstruction }] } }
              : {}),
            contents:
              input.contents && input.contents.length > 0
                ? input.contents
                : [{ parts: [{ text: input.prompt || '' }] }],
            generationConfig: {
              temperature: input.temperature ?? 0.8,
              maxOutputTokens: input.maxOutputTokens ?? 4096,
              responseMimeType: input.responseMimeType ?? 'application/json',
            },
          }),
        });

        if (!response.ok) {
          lastError = `Gemini (${modelName}) trả về HTTP ${response.status}`;
          const retryable = RETRYABLE_STATUS.includes(response.status);
          // 404/429/5xx: model này không dùng được lúc này → sang model kế.
          // Lỗi tạm thời ở model đầu chuỗi thì thử lại cùng model một lần.
          if (retryable && attempt < maxAttempts - 1) {
            await new Promise((resolve) => setTimeout(resolve, 1000));
            continue;
          }
          if (!retryable && response.status !== 404) {
            // 400/401/403: sai key / sai payload — đổi model cũng không cứu được.
            throw new ApiError(
              502,
              `${input.failureLabel} (${lastError}). Kiểm tra lại GEMINI_API_KEY trên máy chủ.`
            );
          }
          break; // sang model kế tiếp
        }

        const data = (await response.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        };
        raw =
          data.candidates?.[0]?.content?.parts
            ?.map((part) => part.text || '')
            .join('')
            .trim() || '';
        if (!raw) throw new Error('Gemini không trả nội dung.');
        usedModel = modelName;
        lastError = '';
        break outer;
      } catch (error) {
        if (error instanceof ApiError) throw error;
        // Lỗi mạng/timeout: thử lại cùng model (nếu còn lượt) rồi sang model kế.
        lastError = error instanceof Error ? error.message : 'lỗi không xác định';
        if (attempt < maxAttempts - 1) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
          continue;
        }
      }
    }
    // Giãn cách ngắn giữa các model để tránh dồn dập quota.
    if (modelIndex < chain.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
  if (!raw) {
    throw new ApiError(
      502,
      `${input.failureLabel} (${lastError || 'lỗi không xác định'}). Đã thử các model dự phòng nhưng đều lỗi — thử lại sau ít phút hoặc chọn model khác.`
    );
  }
  return { raw, model: usedModel };
}

/** Tên cũ cho các luồng sinh/chấm đoạn văn (JSON mode) — giữ nguyên call site. */
const callGeminiJsonText = callGeminiText;

function countHanziChars(text: string): number {
  return [...text].filter((char) => /[\u3400-\u9fff]/.test(char)).length;
}

/** Cắt bớt câu ở cuối để tổng số chữ Hán của thân đoạn không vượt giới hạn (giữ tối thiểu 8 câu). */
function trimSentencesToMaxHanzi(sentences: ReadingSentence[], maxChars: number): ReadingSentence[] {
  const kept = [...sentences];
  let total = kept.reduce((sum, sentence) => sum + countHanziChars(sentence.hanzi), 0);
  while (kept.length > 8 && total > maxChars) {
    const removed = kept.pop() as ReadingSentence;
    total -= countHanziChars(removed.hanzi);
  }
  return kept;
}

/**
 * Gọi Gemini sinh một đoạn văn tiếng Trung CHỈ dùng các từ vựng đã chọn
 * (cộng từ ngữ pháp tối thiểu để nối câu), kèm pinyin và bản dịch tiếng Việt
 * từng câu. `context` (tùy chọn) là ngữ cảnh cụ thể người dùng chọn/nhập để
 * mọi câu diễn ra mạch lạc trong đó; bỏ trống thì AI tự chọn một ngữ cảnh cụ
 * thể phù hợp với từ đã chọn. Đầu ra được hậu kiểm theo tập chữ được phép:
 * model thêm từ chưa học thì sinh lại một lần, vẫn vi phạm thì loại câu đó.
 */
export async function generateReadingPassage(input: {
  words: ReadingSourceWord[];
  lessonName: string;
  /** Model người dùng chọn (phải qua isAllowedReadingModel); bỏ trống = mặc định máy chủ. */
  model?: string;
  /**
   * Ngữ cảnh cụ thể cho đoạn văn (tiếng Việt, tối đa MAX_READING_CONTEXT_LENGTH ký tự).
   * Chỉ để định hướng nội dung — phạm vi từ vựng vẫn bị giới hạn tuyệt đối như cũ.
   */
  context?: string;
  /**
   * Đoạn dài kiểu Quiz tổng hợp: thân đoạn khoảng 200–300 chữ Hán (tối đa 300),
   * prompt nhận tối đa MAX_LONG_READING_WORDS từ.
   */
  longForm?: boolean;
  /**
   * Kho từ đầy đủ của user để hậu kiểm phạm vi (khi `words` chỉ là phần chọn
   * mẫu trong prompt của đoạn dài). Bỏ trống thì phạm vi theo đúng `words`.
   */
  scopeWords?: ReadingSourceWord[];
}): Promise<{
  title: string;
  titleMeaning: string;
  sentences: ReadingSentence[];
  /** Câu hỏi kiểm tra hiểu sinh kèm đoạn văn (tối đa READING_QUESTION_COUNT). */
  questions: ReadingQuestion[];
  /** Model thực tế đã sinh thành công (có thể là dự phòng nếu model chính lỗi). */
  model: string;
}> {
  if (!GEMINI_API_KEY) {
    throw new ApiError(
      503,
      'Máy chủ chưa cấu hình GEMINI_API_KEY nên chưa tạo được đoạn văn.'
    );
  }

  const words = input.words.slice(
    0,
    input.longForm ? MAX_LONG_READING_WORDS : MAX_READING_ITEMS
  );
  const lessonName = clamp(input.lessonName, 120).replace(/\s+/g, ' ') || 'Bài học';
  const context =
    clamp(input.context ?? '', MAX_READING_CONTEXT_LENGTH).replace(/\s+/g, ' ').trim();

  // Tập chữ được phép: chữ của kho từ đã chọn (+ toàn bộ kho của user khi truyền
  // scopeWords cho đoạn dài) + từ ngữ pháp tối thiểu (xem buildAllowedReadingChars).
  const allowedChars = buildAllowedReadingChars(
    input.scopeWords && input.scopeWords.length > 0 ? input.scopeWords : words
  );

  const buildPrompt = (outOfScopeChars: string[]) =>
    [
      'Bạn là giáo viên tiếng Trung viết bài đọc cho người Việt.',
      ...(input.longForm
        ? [
            'Hãy viết MỘT đoạn văn tiếng Trung liền mạch dài khoảng 200–300 chữ Hán (13–17 câu, mỗi câu 14–22 chữ Hán), trình độ HSK2–HSK3,',
          ]
        : ['Hãy viết MỘT đoạn văn tiếng Trung liền mạch 5–8 câu, trình độ HSK2–HSK3,']),
      ...(context
        ? [
            `Ngữ cảnh cụ thể của đoạn văn: "${context}"`,
            '- Mọi câu phải diễn ra trong ngữ cảnh trên: thống nhất nhân vật, không gian và thời gian; câu sau tiếp nối câu trước một cách mạch lạc, có mở đầu và kết thúc rõ ràng trong ngữ cảnh đó. Không nhảy chủ đề giữa các câu.',
            '- Ngữ cảnh chỉ để định hướng nội dung. Quy tắc phạm vi từ vựng bên dưới vẫn tuyệt đối: nếu ngữ cảnh cần từ chưa có trong danh sách thì diễn đạt bằng các từ đã cho gần nhất hoặc thu hẹp tình huống cho vừa các từ đã cho, không được thêm từ mới.',
          ]
        : [
            'Ngữ cảnh: hãy tự chọn MỘT ngữ cảnh cụ thể, mạch lạc (ví dụ một tình huống đời thường) phù hợp với các từ vựng dưới đây, rồi viết mọi câu trong ngữ cảnh đó: thống nhất nhân vật, không gian và thời gian; câu sau tiếp nối câu trước, có mở đầu và kết thúc rõ ràng. Không nhảy chủ đề giữa các câu.',
          ]),
      '',
      'QUY TẮC CỨNG VỀ PHẠM VI TỪ VỰNG — bắt buộc tuân thủ tuyệt đối:',
      '- Đoạn văn, tiêu đề, câu hỏi và đáp án CHỈ được dùng các từ vựng trong danh sách dưới đây làm từ nội dung. Giữ nguyên chữ Hán của từng từ, không thay bằng từ khác nghĩa gần giống.',
      '- TUYỆT ĐỐI không thêm từ vựng chưa học: không bịa thêm danh từ, động từ, tính từ, thành ngữ, đồ vật, hoạt động, món ăn, địa danh hay tên riêng nào ngoài danh sách.',
      `- Chỉ được dùng thêm các từ ngữ pháp tối thiểu sau để nối câu (không tính là từ vựng mới): ${READING_GRAMMAR_WORDS_FOR_PROMPT}. Ngoài các từ này và danh sách từ vựng, không dùng thêm chữ Hán nào khác.`,
      '- Nếu một ý không diễn đạt được bằng các từ đã cho thì bỏ ý đó và viết câu ngắn hơn bằng từ đã cho. Cấm dùng từ mới để câu nghe hay hơn.',
      '- Ưu tiên dùng càng nhiều từ trong danh sách càng tốt nhưng vẫn phải tự nhiên; dùng lại một từ nhiều lần được phép, không cần dùng hết tất cả các từ.',
      ...(input.longForm
        ? [
            'Mỗi câu dài 14–22 chữ Hán, không đánh số câu trong trường hanzi. Tổng độ dài toàn bộ thân đoạn văn khoảng 200–300 chữ Hán, tối đa không vượt quá 300 chữ Hán.',
          ]
        : ['Mỗi câu dài 8–25 chữ Hán, không đánh số câu trong trường hanzi.']),
      ...(outOfScopeChars.length > 0
        ? [
            '',
            `LƯU Ý LẦN VIẾT LẠI: lần trước bạn đã dùng các chữ ngoài phạm vi từ vựng sau: ${outOfScopeChars.join(
              '、'
            )}. Hãy viết lại hoàn toàn, tuyệt đối không dùng các chữ này nữa (trừ khi chữ đó có trong danh sách từ vựng) và tự kiểm tra từng câu trước khi trả.`,
          ]
        : []),
      '',
      `Từ vựng của bài "${lessonName}":`,
      ...words.map(
        (word, index) =>
          `${index + 1}. ${word.hanzi}${word.pinyin ? ` (${word.pinyin})` : ''}${
            word.meaning ? ` — ${word.meaning}` : ''
          }`
      ),
      '',
      'Trả về DUY NHẤT JSON đúng dạng sau, không thêm chữ nào ngoài JSON:',
      '{"title":"tiêu đề tiếng Trung ngắn","titleMeaning":"nghĩa tiếng Việt của tiêu đề",',
      '"sentences":[{"hanzi":"câu tiếng Trung","pinyin":"pinyin cả câu có dấu thanh","meaning":"bản dịch tiếng Việt tự nhiên"}],',
      '"questions":[{"question":"câu hỏi tiếng Trung kiểm tra việc hiểu đoạn văn","answer":"đáp án chuẩn ngắn gọn bằng tiếng Trung"}]}',
      '- title: tối đa 12 chữ Hán và cũng chỉ dùng từ trong danh sách từ vựng (+ từ ngữ pháp tối thiểu).',
      '- pinyin: pinyin của cả câu, các âm tiết cách nhau bằng khoảng trắng.',
      '- meaning: dịch sát nghĩa nhưng tự nhiên, không thêm giải thích.',
      `- questions: đúng ${READING_QUESTION_COUNT} câu hỏi kiểm tra hiểu nội dung đoạn văn vừa viết, BẰNG TIẾNG TRUNG (chữ Hán giản thể, trình độ HSK2–HSK3),`,
      '  bám sát chi tiết trong đoạn (nhân vật, hành động, nơi chốn, thời gian, nguyên nhân...),',
      '  chỉ hỏi những gì trả lời được từ đoạn văn, dùng từ ngữ đơn giản; câu hỏi không chứa tiếng Việt.',
      '  Câu hỏi và đáp án cũng chỉ được dùng từ vựng trong danh sách + các từ ngữ pháp tối thiểu ở trên, không thêm từ mới ngoài danh sách.',
      '- answer: đáp án chuẩn ngắn gọn đúng một ý, viết bằng tiếng Trung (chữ Hán), không thêm giải thích,',
      '  không chứa tiếng Việt — đây là câu trả lời học viên phải viết lại được bằng tiếng Trung.',
    ].join('\n');

  let sentences: ReadingSentence[] = [];
  let title = '';
  let titleMeaning = '';
  let questions: ReadingQuestion[] = [];
  let usedModel = '';
  let outOfScopeChars: string[] = [];

  // Tối đa 2 lượt: lượt đầu theo prompt thường; vi phạm phạm vi từ vựng thì viết lại
  // kèm danh sách chữ ngoài phạm vi (temperature thấp hơn để bám quy tắc hơn).
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { raw, model } = await callGeminiJsonText({
      prompt: buildPrompt(outOfScopeChars),
      model: input.model,
      temperature: attempt === 0 ? 0.8 : 0.5,
      // Tăng ngân sách token để chứa thêm phần questions cùng đoạn văn (đoạn dài cần nhiều hơn).
      maxOutputTokens: input.longForm ? 8192 : 6144,
      failureLabel: 'Không tạo được đoạn văn lúc này',
    });
    usedModel = model;

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new ApiError(502, 'Gemini trả dữ liệu không hợp lệ. Thử lại sau ít phút.');
    }

    const source = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<
      string,
      unknown
    >;
    const rawSentences = (Array.isArray(source.sentences) ? source.sentences : [])
      .slice(0, input.longForm ? 18 : MAX_SENTENCES)
      .map(normalizeSentence)
      .filter((sentence): sentence is ReadingSentence => sentence !== null);

    if (rawSentences.length < 2) {
      throw new ApiError(502, 'Đoạn văn AI trả về chưa đủ câu. Thử tạo lại.');
    }

    const rawTitle = clamp(source.title, 80);
    const rawTitleMeaning = clamp(source.titleMeaning, 200);

    // Câu hỏi sinh kèm: thiếu/hỏng/không đúng phạm vi không làm hỏng đoạn văn — chỉ lưu phần dùng được.
    const pickQuestions = (): ReadingQuestion[] =>
      (Array.isArray(source.questions) ? source.questions : [])
        .slice(0, READING_QUESTION_COUNT)
        .map((rawQuestion) => normalizeQuestion(rawQuestion, allowedChars))
        .filter((question): question is ReadingQuestion => question !== null);

    const offenders = [
      ...new Set([
        ...findOutOfScopeChars(rawTitle, allowedChars),
        ...rawSentences.flatMap((sentence) => findOutOfScopeChars(sentence.hanzi, allowedChars)),
      ]),
    ];

    if (offenders.length === 0) {
      sentences = rawSentences;
      title = rawTitle;
      titleMeaning = rawTitleMeaning;
      questions = pickQuestions();
      break;
    }

    outOfScopeChars = offenders;
    if (attempt === 1) {
      // Sinh lại vẫn thêm từ ngoài phạm vi: chỉ giữ câu/tiêu đề hợp lệ, tuyệt đối không lưu từ mới vào DB.
      sentences = rawSentences.filter(
        (sentence) => findOutOfScopeChars(sentence.hanzi, allowedChars).length === 0
      );
      title = findOutOfScopeChars(rawTitle, allowedChars).length === 0 ? rawTitle : '';
      titleMeaning = title ? rawTitleMeaning : '';
      questions = pickQuestions();
      if (sentences.length < 2) {
        throw new ApiError(
          502,
          `AI vẫn thêm từ vựng ngoài các bài đã chọn (${offenders.join(
            '、'
          )}). Hãy thử tạo lại, đổi model khác hoặc chọn thêm các từ đó vào bài học trước.`
        );
      }
    }
    // attempt 0 vi phạm: lặp lại lượt 2 với danh sách chữ ngoài phạm vi trong prompt.
  }

  return {
    title,
    titleMeaning,
    // Đoạn dài: cứng tối đa MAX_LONG_READING_CHARS chữ Hán ở thân đoạn.
    sentences: input.longForm
      ? trimSentencesToMaxHanzi(sentences, MAX_LONG_READING_CHARS)
      : sentences,
    questions,
    model: usedModel,
  };
}

/**
 * Chấm câu trả lời của học viên cho các câu hỏi hiểu đoạn văn bằng Gemini:
 * đúng ý chính là đúng, sai cho nhận xét ngắn + đáp án chuẩn từng câu.
 */
export async function gradeReadingAnswers(input: {
  title: string;
  sentences: ReadingSentence[];
  questions: ReadingQuestion[];
  answers: string[];
  model?: string;
}): Promise<ReadingGradeResult> {
  const questions = input.questions.slice(0, READING_QUESTION_COUNT);
  if (questions.length === 0) {
    throw new ApiError(400, 'Đoạn văn này chưa có câu hỏi để chấm.');
  }
  const answers = questions.map((_, index) =>
    clamp(input.answers[index] ?? '', 500)
  );

  const prompt = [
    'Bạn là giáo viên tiếng Trung chấm bài đọc cho người Việt.',
    'Học viên trả lời các câu hỏi kiểm tra hiểu nội dung đoạn văn bằng tiếng Trung (chữ Hán).',
    'Chấm từng câu: đúng ý chính là đúng (chấp nhận cách diễn đạt tiếng Trung khác nhưng cùng nghĩa,',
    'chấp nhận thiếu chủ ngữ nếu ý vẫn rõ); sai ý, trả lời lạc đề hoặc để trống là sai.',
    'Đáp án chuẩn có thể bằng tiếng Trung (đoạn mới) hoặc tiếng Việt (đoạn cũ) — cứ chấm theo nghĩa tương đương.',
    'Feedback phải ngắn gọn bằng tiếng Việt, nói rõ vì sao đúng/chưa đúng;',
    'nếu sai thì nêu lại ý đúng cần có (trích nguyên đáp án chuẩn tiếng Trung nếu đáp án chuẩn là tiếng Trung).',
    '',
    `Đoạn văn "${clamp(input.title, 120) || 'Đoạn văn luyện đọc'}":`,
    ...input.sentences.map(
      (sentence, index) =>
        `${index + 1}. ${sentence.hanzi}${sentence.meaning ? ` — ${sentence.meaning}` : ''}`
    ),
    '',
    'Câu hỏi, đáp án chuẩn và câu trả lời của học viên:',
    ...questions.map(
      (question, index) =>
        `${index}. Hỏi: ${question.question} | Đáp án chuẩn: ${question.answer} | Học viên: ${
          answers[index] || '(bỏ trống)'
        }`
    ),
    '',
    `Trả về DUY NHẤT JSON đúng dạng sau với đúng ${questions.length} phần tử, index từ 0 đến ${
      questions.length - 1
    }, không thêm chữ nào ngoài JSON:`,
    '{"results":[{"index":0,"correct":true,"feedback":"nhận xét ngắn bằng tiếng Việt"}]}',
  ].join('\n');

  const { raw, model } = await callGeminiJsonText({
    prompt,
    model: input.model,
    temperature: 0.2,
    maxOutputTokens: 2048,
    failureLabel: 'Không chấm được câu trả lời lúc này',
  });

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ApiError(502, 'AI trả kết quả chấm không hợp lệ. Thử chấm lại sau ít phút.');
  }

  const source = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<
    string,
    unknown
  >;
  const byIndex = new Map<number, Record<string, unknown>>();
  if (Array.isArray(source.results)) {
    for (const item of source.results) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const record = item as Record<string, unknown>;
      const index = Number(record.index);
      if (Number.isInteger(index)) byIndex.set(index, record);
    }
  }

  const results = questions.map((question, index) => {
    const record = byIndex.get(index);
    const correct = record?.correct === true;
    return {
      index,
      correct,
      feedback:
        clamp(record?.feedback, 300) ||
        (correct ? 'Đúng ý chính.' : 'Chưa đúng ý. Hãy đọc lại đoạn văn và thử lại.'),
      correctAnswer: question.answer,
    };
  });
  const score = results.filter((item) => item.correct).length;
  return {
    score,
    total: questions.length,
    percent: questions.length > 0 ? Math.round((score / questions.length) * 100) : 0,
    results,
    model,
  };
}
