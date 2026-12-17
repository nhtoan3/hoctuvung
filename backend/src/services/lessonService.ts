import { emptyGrammarDoc, grammarDocToText, normalizeGrammarDoc } from '../domain/grammarDoc.js';
import { ApiError } from '../errors.js';
import {
  deleteLesson,
  fetchOwnLessons,
  fetchPublicLessons,
  fetchSharedLessons,
  syncAllLessons,
  updateLessonSharing,
  upsertLesson,
} from '../repositories/lessonRepository.js';
import {
  DialogueContent,
  DialogueQuestion,
  DialogueQuestionType,
  DialogueTurn,
  Lesson,
  LessonKind,
  LessonRef,
  VocabItem,
} from '../types.js';
import { asBody, str } from '../utils/validation.js';

function normalizeItemsInput(raw: unknown): VocabItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item, idx) => ({
      id: Number(item.id) || idx + 1,
      hanzi: String(item.hanzi ?? ''),
      pinyin: String(item.pinyin ?? ''),
      meaning: String(item.meaning ?? ''),
      radicals: String(item.radicals ?? ''),
      status: (item.status === 1 || item.status === 2 ? item.status : 0) as VocabItem['status'],
    }));
}

const DIALOGUE_QUESTION_TYPES: DialogueQuestionType[] = [
  'single_choice',
  'multi_choice',
  'true_false',
  'fill_blank',
  'ordering',
  'short_answer',
];

function normalizeDialogueInput(raw: unknown): DialogueContent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;

  const turns: DialogueTurn[] = (Array.isArray(source.turns) ? source.turns : [])
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .slice(0, 200)
    .map((item, idx) => ({
      id: Number(item.id) || idx + 1,
      speaker: str(item.speaker).slice(0, 40),
      hanzi: str(item.hanzi).slice(0, 500),
      pinyin: str(item.pinyin).slice(0, 500),
      meaning: str(item.meaning).slice(0, 1000),
      audioUrl: typeof item.audioUrl === 'string' ? item.audioUrl.slice(0, 1000) : null,
    }));

  const questions: DialogueQuestion[] = (Array.isArray(source.questions) ? source.questions : [])
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .slice(0, 100)
    .map((item, idx) => {
      const type = DIALOGUE_QUESTION_TYPES.includes(item.type as DialogueQuestionType)
        ? (item.type as DialogueQuestionType)
        : 'single_choice';
      const question: DialogueQuestion = {
        id: Number(item.id) || idx + 1,
        type,
        prompt: str(item.prompt).slice(0, 2000),
        options: Array.isArray(item.options)
          ? item.options.map((value) => str(value).slice(0, 500))
          : undefined,
        explanation: typeof item.explanation === 'string'
          ? item.explanation.slice(0, 2000)
          : undefined,
        rubric: typeof item.rubric === 'string' ? item.rubric.slice(0, 2000) : undefined,
        points: Number.isFinite(Number(item.points))
          ? Math.max(0, Math.trunc(Number(item.points)))
          : undefined,
      };
      if (Array.isArray(item.answer)) {
        question.answer = item.answer.map((value) =>
          typeof value === 'number' ? value : str(value)
        ) as number[] | string[];
      } else if (typeof item.answer === 'string') {
        question.answer = item.answer.slice(0, 2000);
      }
      return question;
    });

  return {
    title: str(source.title).slice(0, 200) || undefined,
    scenario: str(source.scenario).slice(0, 1000) || undefined,
    level: str(source.level).slice(0, 50) || undefined,
    audioUrl: typeof source.audioUrl === 'string' ? source.audioUrl.slice(0, 1000) : null,
    turns,
    questions,
  };
}

/** Độ dài tối đa nội dung bài ngữ pháp (ký tự). */
const MAX_NOTE_TEXT_LENGTH = 200_000;

function normalizeKindInput(raw: unknown): LessonKind {
  if (raw === 'dialogue' || raw === 'note') return raw;
  return 'vocab';
}

export function parseLesson(body: unknown, userId: string): Lesson {
  const source = asBody(body);
  const id = str(source.id).trim();
  const name = str(source.name).trim();
  if (!id) throw new ApiError(400, 'Bài học thiếu id.');
  if (!name) throw new ApiError(400, 'Tên bài học không được để trống.');
  const kind = normalizeKindInput(source.kind);
  const noteDoc = kind === 'note' ? normalizeGrammarDoc(source.noteDoc) : emptyGrammarDoc();
  return {
    id,
    name,
    createdAt: Number(source.createdAt) || Date.now(),
    items: kind === 'note' ? [] : normalizeItemsInput(source.items),
    kind,
    dialogue: kind === 'dialogue' ? normalizeDialogueInput(source.dialogue) : null,
    noteDoc,
    // Văn bản thuần luôn do server sinh từ document, client không gửi.
    noteText: kind === 'note' ? grammarDocToText(noteDoc).slice(0, MAX_NOTE_TEXT_LENGTH) : '',
    isPublic: Boolean(source.isPublic),
    ownerId: userId,
  };
}

/** Chuẩn hóa tham chiếu bài học trong body (bài của mình hoặc được chia sẻ). */
export function parseLessonRef(raw: unknown): LessonRef {
  const source = asBody(raw);
  const ownerId = str(source.ownerId).trim();
  const lessonId = str(source.lessonId).trim();
  if (!ownerId || !lessonId) {
    throw new ApiError(400, 'Bài học thiếu ownerId hoặc id.');
  }
  return { ownerId, lessonId };
}

/** Danh sách id tài khoản được chia sẻ, bỏ rỗng/trùng và giới hạn số lượng. */
function parseSharedWith(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const ids = raw
    .filter((value): value is string => typeof value === 'string')
    .map((value) => value.trim())
    .filter(Boolean);
  return [...new Set(ids)].slice(0, 500);
}

export function listOwnLessons(userId: string): Promise<Lesson[]> {
  return fetchOwnLessons(userId);
}

export function listPublicLessons(viewerId?: string): Promise<Lesson[]> {
  return fetchPublicLessons(viewerId);
}

export function listSharedLessons(userId: string): Promise<Lesson[]> {
  return fetchSharedLessons(userId);
}

export async function saveLesson(
  userId: string,
  rawId: unknown,
  rawBody: unknown
): Promise<Lesson> {
  const body = asBody(rawBody);
  const lesson = parseLesson({ ...body, id: str(rawId) }, userId);
  await upsertLesson(lesson, userId);
  return lesson;
}

/** Chia sẻ: công khai (mọi người) hoặc danh sách tài khoản cụ thể. */
export async function shareLesson(
  userId: string,
  rawId: unknown,
  rawBody: unknown
): Promise<{ isPublic: boolean; sharedWith: string[] }> {
  const id = str(rawId).trim();
  if (!id) throw new ApiError(400, 'Bài học thiếu id.');
  const body = asBody(rawBody);
  const isPublic = Boolean(body.isPublic);
  const sharedWith = isPublic ? [] : parseSharedWith(body.sharedWith);
  await updateLessonSharing(id, userId, isPublic, sharedWith);
  return { isPublic, sharedWith };
}

export async function removeLesson(userId: string, rawId: unknown): Promise<void> {
  const id = String(rawId ?? '').trim();
  if (!id) throw new ApiError(400, 'Bài học thiếu id.');
  await deleteLesson(id, userId);
}

export async function syncLessons(userId: string, rawBody: unknown): Promise<Lesson[]> {
  const body = asBody(rawBody);
  const raw = Array.isArray(body.lessons) ? body.lessons : null;
  if (!raw) throw new ApiError(400, 'Danh sách bài học không hợp lệ.');
  const lessons = raw.map((item: unknown) => parseLesson(item, userId));
  await syncAllLessons(lessons, userId);
  return lessons;
}
