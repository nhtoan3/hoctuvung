import { Prisma } from '@prisma/client';
import { ApiError } from '../errors.js';
import { DialogueAttempt } from '../types.js';
import { getPrisma, toApiError } from './client.js';

// ============================================================
// Lượt làm bài hội thoại (dialogue_attempts) — Prisma model
// ============================================================

interface DialogueAttemptModelRow {
  id: string;
  owner_id: string;
  lesson_id: string;
  kind: string;
  score: Prisma.Decimal | null;
  payload: unknown;
  detail: unknown;
  created_at: Date;
}

const ATTEMPT_SELECT = {
  id: true,
  owner_id: true,
  lesson_id: true,
  kind: true,
  score: true,
  payload: true,
  detail: true,
  created_at: true,
} satisfies Prisma.DialogueAttemptSelect;

function rowToAttempt(row: DialogueAttemptModelRow): DialogueAttempt {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    lessonId: String(row.lesson_id),
    kind: row.kind === 'pronunciation' ? 'pronunciation' : 'questions',
    score: row.score === null || row.score === undefined ? null : Number(row.score),
    payload: row.payload,
    detail: row.detail,
    createdAt: row.created_at.toISOString(),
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
    const row = await getPrisma().dialogueAttempt.create({
      data: {
        user_id: input.userId,
        owner_id: input.ownerId,
        lesson_id: input.lessonId,
        kind: input.kind,
        score: input.score,
        payload: (input.payload ?? {}) as Prisma.InputJsonValue,
        detail: (input.detail ?? {}) as Prisma.InputJsonValue,
      },
      select: ATTEMPT_SELECT,
    });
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
    const rows = await getPrisma().dialogueAttempt.findMany({
      where: {
        user_id: userId,
        owner_id: ownerId,
        lesson_id: lessonId,
        kind,
      },
      orderBy: { created_at: 'desc' },
      take: 50,
      select: ATTEMPT_SELECT,
    });
    return rows.map(rowToAttempt);
  } catch (error) {
    throw toApiError(error, 500);
  }
}
