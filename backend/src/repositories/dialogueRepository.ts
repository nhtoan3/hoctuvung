import { ApiError } from '../errors.js';
import { DialogueAttempt } from '../types.js';
import { client } from './client.js';

interface DialogueAttemptRow {
  id: string;
  user_id: string;
  owner_id: string;
  lesson_id: string;
  kind: 'pronunciation' | 'questions';
  score: number | null;
  payload: unknown;
  detail: unknown;
  created_at: string;
}

const ATTEMPT_COLUMNS = 'id, user_id, owner_id, lesson_id, kind, score, payload, detail, created_at';

function rowToAttempt(row: DialogueAttemptRow): DialogueAttempt {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    lessonId: String(row.lesson_id),
    kind: row.kind === 'pronunciation' ? 'pronunciation' : 'questions',
    score: row.score === null || row.score === undefined ? null : Number(row.score),
    payload: row.payload,
    detail: row.detail,
    createdAt: String(row.created_at),
  };
}

/** Lưu một lượt làm bài của user (không phải chủ bài vẫn lưu được). */
export async function saveDialogueAttempt(input: {
  userId: string;
  ownerId: string;
  lessonId: string;
  kind: 'pronunciation' | 'questions';
  score: number | null;
  payload: unknown;
  detail: unknown;
}): Promise<DialogueAttempt> {
  const { data, error } = await client()
    .from('dialogue_attempts')
    .insert({
      user_id: input.userId,
      owner_id: input.ownerId,
      lesson_id: input.lessonId,
      kind: input.kind,
      score: input.score,
      payload: input.payload ?? {},
      detail: input.detail ?? {},
    })
    .select(ATTEMPT_COLUMNS)
    .single();
  if (error) throw new ApiError(500, error.message);
  return rowToAttempt(data as DialogueAttemptRow);
}

/** Lịch sử làm bài của chính user cho một bài hội thoại. */
export async function fetchDialogueAttempts(
  userId: string,
  ownerId: string,
  lessonId: string,
  kind: 'pronunciation' | 'questions'
): Promise<DialogueAttempt[]> {
  const { data, error } = await client()
    .from('dialogue_attempts')
    .select(ATTEMPT_COLUMNS)
    .eq('user_id', userId)
    .eq('owner_id', ownerId)
    .eq('lesson_id', lessonId)
    .eq('kind', kind)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw new ApiError(500, error.message);
  return ((data || []) as DialogueAttemptRow[]).map(rowToAttempt);
}
