import {
  AttemptResult,
  DialogueQuestion,
  QuestionGradeResult,
} from '../types.js';

/** Chuẩn hoá chuỗi để so khớp: trim, lowercase, bỏ khoảng trắng & dấu câu. */
function normalizeText(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]/gu, '');
}

function toNumberList(value: unknown): number[] {
  const list = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
  return list
    .map((item) => Number(item))
    .filter((item) => Number.isFinite(item));
}

function toStringList(value: unknown): string[] {
  const list = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
  return list.map((item) => String(item ?? ''));
}

function sameNumberSet(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((value) => setA.has(value)) && setA.size === b.length;
}

function sameStringSequence(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((value, index) => normalizeText(value) === normalizeText(b[index]));
}

function pointsFor(question: DialogueQuestion): number {
  const points = Number(question.points);
  return Number.isFinite(points) && points > 0 ? Math.trunc(points) : 10;
}

/** Chấm một câu hỏi trắc nghiệm / điền khuyết / sắp xếp. */
function gradeOne(
  question: DialogueQuestion,
  value: unknown
): { correct: boolean; correctAnswer: QuestionGradeResult['correctAnswer'] } {
  switch (question.type) {
    case 'single_choice':
    case 'true_false': {
      const expected = toNumberList(question.answer)[0];
      const actual = toNumberList(value)[0];
      return {
        correct: expected !== undefined && actual !== undefined && expected === actual,
        correctAnswer: toNumberList(question.answer),
      };
    }
    case 'multi_choice': {
      const expected = toNumberList(question.answer);
      const actual = toNumberList(value);
      return {
        correct: expected.length > 0 && sameNumberSet(expected, actual),
        correctAnswer: expected,
      };
    }
    case 'fill_blank': {
      const accepted = toStringList(question.answer)
        .map(normalizeText)
        .filter(Boolean);
      const actual = normalizeText(value);
      return {
        correct: actual !== '' && accepted.includes(actual),
        correctAnswer: question.answer ?? null,
      };
    }
    case 'ordering': {
      const expected = toStringList(question.answer);
      const actual = toStringList(value);
      return {
        correct:
          expected.length > 0 &&
          expected.length === actual.length &&
          sameStringSequence(expected, actual),
        correctAnswer: expected,
      };
    }
    default:
      return { correct: false, correctAnswer: null };
  }
}

/**
 * Chấm toàn bộ bộ câu hỏi của một bài hội thoại.
 * short_answer chưa chấm được ở Phase B: trả `graded: false` và không tính
 * vào tổng điểm để không làm sai lệch kết quả.
 */
export function gradeQuestions(
  questions: DialogueQuestion[],
  rawAnswers: unknown
): AttemptResult {
  const answers = new Map<number, unknown>();
  if (Array.isArray(rawAnswers)) {
    for (const row of rawAnswers) {
      if (!row || typeof row !== 'object') continue;
      const record = row as Record<string, unknown>;
      const id = Number(record.questionId);
      if (Number.isFinite(id)) answers.set(id, record.value);
    }
  }

  let score = 0;
  let maxScore = 0;
  const results: QuestionGradeResult[] = questions.map((question) => {
    const maxPoints = pointsFor(question);
    const value = answers.get(question.id);

    if (question.type === 'short_answer') {
      return {
        questionId: question.id,
        type: question.type,
        graded: false,
        correct: null,
        awarded: 0,
        maxPoints,
        correctAnswer: null,
        feedback:
          'Câu trả lời ngắn sẽ được chấm bằng AI ở bản cập nhật sau. Câu này chưa tính điểm.',
      };
    }

    maxScore += maxPoints;
    const { correct, correctAnswer } = gradeOne(question, value);
    if (correct) score += maxPoints;
    return {
      questionId: question.id,
      type: question.type,
      graded: true,
      correct,
      awarded: correct ? maxPoints : 0,
      maxPoints,
      correctAnswer,
    };
  });

  const percent = maxScore > 0 ? Math.round((score / maxScore) * 100) : 0;
  return { score, maxScore, percent, results };
}
