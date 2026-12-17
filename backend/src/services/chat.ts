import { GEMINI_API_KEY } from '../config.js';
import { ApiError } from '../errors.js';
import { callGeminiText } from './reading.js';
import { ChatMessage } from '../types.js';

/**
 * Chat AI toàn cục (đợt 1): hỏi đáp chung với vai trợ lý học tiếng Trung.
 * Hội thoại chỉ sống trong phiên app của người dùng — không lưu DB/localStorage.
 * Mọi lượt đều đi qua backend tới Gemini (frontend không giữ key).
 */

/** Số lượt hội thoại gần nhất gửi kèm mỗi lần hỏi (cắt ngữ cảnh khỏi phình to). */
export const MAX_CHAT_TURNS = 20;
/** Độ dài tối đa một tin nhắn gửi lên máy chủ. */
export const MAX_CHAT_MESSAGE_CHARS = 2000;
/** Tổng độ dài tối đa toàn bộ hội thoại gửi kèm. */
export const MAX_CHAT_TOTAL_CHARS = 12000;
/** Hạn tổng cho cả chuỗi model dự phòng của một lượt trả lời. */
const CHAT_DEADLINE_MS = 45000;

const RATE_WINDOW_MS = 10 * 60 * 1000;
/** Cho phép tối đa 20 lượt chat / 10 phút / tài khoản (chat tần suất cao hơn sinh đoạn văn). */
const CHAT_MAX_PER_WINDOW = 20;

/** userId -> các mốc thời gian chat gần đây (chống lạm dụng chi phí AI). */
const chatLog = new Map<string, number[]>();

/** Cho phép tối đa 20 lượt chat / 10 phút / tài khoản. */
export function allowChatMessage(userId: string): boolean {
  const now = Date.now();
  const recent = (chatLog.get(userId) || []).filter(
    (time) => now - time < RATE_WINDOW_MS
  );
  if (recent.length >= CHAT_MAX_PER_WINDOW) {
    chatLog.set(userId, recent);
    return false;
  }
  recent.push(now);
  chatLog.set(userId, recent);

  if (chatLog.size > 500) {
    for (const [key, times] of chatLog) {
      if (times.every((time) => now - time >= RATE_WINDOW_MS)) chatLog.delete(key);
    }
  }
  return true;
}

function clamp(value: unknown, maxLength: number): string {
  return String(value ?? '')
    .trim()
    .slice(0, maxLength);
}

/**
 * Chuẩn hóa hội thoại client gửi để tránh lạm dụng/token phình:
 * - chỉ giữ role `user`/`assistant` (client không gửi được `system`),
 * - bỏ tin rỗng, cắt mỗi tin còn 2000 ký tự,
 * - chỉ lấy 20 lượt gần nhất và tổng ≤12000 ký tự (cắt từ đầu),
 * - lượt cuối phải là của user (đang chờ AI trả lời).
 */
export function normalizeChatMessages(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) {
    throw new ApiError(400, 'Danh sách tin nhắn chat không hợp lệ.');
  }
  const cleaned: ChatMessage[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const source = item as Record<string, unknown>;
    if (source.role !== 'user' && source.role !== 'assistant') continue;
    const content = clamp(source.content, MAX_CHAT_MESSAGE_CHARS);
    if (!content) continue;
    cleaned.push({ role: source.role, content });
  }

  // Cửa sổ ngữ cảnh: tối đa 20 lượt gần nhất, tổng tối đa 12000 ký tự.
  let messages = cleaned.slice(-MAX_CHAT_TURNS);
  let total = messages.reduce((sum, message) => sum + message.content.length, 0);
  while (messages.length > 1 && total > MAX_CHAT_TOTAL_CHARS) {
    const dropped = messages.shift() as ChatMessage;
    total -= dropped.content.length;
  }

  if (messages.length === 0 || messages[messages.length - 1].role !== 'user') {
    throw new ApiError(400, 'Hãy nhập câu hỏi trước khi gửi.');
  }
  return messages;
}

const CHAT_SYSTEM_PROMPT = [
  'Bạn là trợ lý học tiếng Trung thân thiện cho người Việt học tiếng Trung.',
  'Trả lời chủ yếu bằng tiếng Việt, ngắn gọn và dễ hiểu.',
  'Khi đưa ví dụ tiếng Trung, luôn kèm pinyin (có dấu thanh) và nghĩa tiếng Việt.',
  'Nếu người dùng hỏi ngoài việc học ngôn ngữ/nội dung học tập, hãy khéo léo gợi ý quay lại chủ đề học tiếng Trung.',
  'Không bịa thông tin; nếu không chắc, hãy nói rõ là chưa chắc chắn.',
].join('\n');

/**
 * Gửi hội thoại tới Gemini và trả câu trả lời + model thực tế đã dùng.
 * Lỗi: 503 thiếu key, 502 khi toàn bộ chuỗi model dự phòng đều lỗi.
 */
export async function chatReply(input: {
  messages: ChatMessage[];
}): Promise<{ reply: string; model: string }> {
  if (!GEMINI_API_KEY) {
    throw new ApiError(
      503,
      'Máy chủ chưa cấu hình GEMINI_API_KEY nên chưa dùng được Chat AI.'
    );
  }

  const contents = input.messages.map((message) => ({
    role: message.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: message.content }],
  }));

  const { raw, model } = await callGeminiText({
    contents,
    systemInstruction: CHAT_SYSTEM_PROMPT,
    temperature: 0.7,
    maxOutputTokens: 2048,
    responseMimeType: 'text/plain',
    deadlineMs: CHAT_DEADLINE_MS,
    failureLabel: 'Không nhận được câu trả lời lúc này',
  });

  return { reply: raw.trim(), model };
}
