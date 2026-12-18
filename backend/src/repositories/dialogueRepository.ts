import { ApiError } from '../errors.js';
import { DialogueAttempt } from '../types.js';
import { jsonb, one, query, toApiError } from './client.js';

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

const ATTEMPT_COLUMNS =
  'id, user_id, owner_id, lesson_id, kind, score, payload, detail, created_at';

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
  try {
    const rows = await query<DialogueAttemptRow>(
      `insert into public.dialogue_attempts
         (user_id, owner_id, lesson_id, kind, score, payload, detail)
       values ($1::uuid, $2::uuid, $3::text, $4::text, $5, $6::jsonb, $7::jsonb)
       returning ${ATTEMPT_COLUMNS}`,
      [
        input.userId,
        input.ownerId,
        input.lessonId,
        input.kind,
        input.score,
        jsonb(input.payload ?? {}),
        jsonb(input.detail ?? {}),
      ]
    );
    const row = one(rows);
    if (!row) throw new ApiError(500, 'Không lưu được lượt làm bài.');
    return rowToAttempt(row);
  } catch (error) {
    throw toApiError(error, 500);
  }
}

/** Lịch sử làm bài của chính user cho một bài hội thoại. */
export async function fetchDialogueAttempts(
  userId: string,
  ownerId: string,
  lessonId: string,
  kind: 'pronunciation' | 'questions'
): Promise<DialogueAttempt[]> {
  try {
    const rows = await query<DialogueAttemptRow>(
      `select ${ATTEMPT_COLUMNS}
       from public.dialogue_attempts
       where user_id = $1::uuid
         and owner_id = $2::uuid
         and lesson_id = $3::text
         and kind = $4::text
       order by created_at desc
       limit 50`,
      [userId, ownerId, lessonId, kind]
    );
    return rows.map(rowToAttempt);
  } catch (error) {
    throw toApiError(error, 500);
  }
}
