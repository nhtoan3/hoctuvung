import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AttemptResult,
  DialogueAttempt,
  DialogueQuestion,
  QuestionGradeResult,
} from '../../types';
import {
  DialogueAnswerInput,
  fetchDialogueAttempts,
  submitDialogueAttempt,
} from '../../utils/apiClient';
import { AppButton } from '../../ui/AppButton';
import { AppTextField } from '../../ui/AppTextField';

interface DialogueQuizViewProps {
  questions: DialogueQuestion[];
  ownerId: string;
  lessonId: string;
  /** Khách chưa đăng nhập không chấm/lưu được điểm. */
  canSubmit?: boolean;
}

type AnswerValue = number[] | string[] | string;

function shuffle<T>(items: T[]): T[] {
  const next = [...items];
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
}

function initialAnswers(questions: DialogueQuestion[]): Record<number, AnswerValue> {
  const map: Record<number, AnswerValue> = {};
  for (const question of questions) {
    if (question.type === 'ordering') {
      map[question.id] = shuffle(question.options || []);
    } else if (question.type === 'fill_blank' || question.type === 'short_answer') {
      map[question.id] = '';
    } else {
      map[question.id] = [];
    }
  }
  return map;
}

function formatAnswer(question: DialogueQuestion): string {
  const answer = question.answer;
  if (Array.isArray(answer)) {
    if (
      question.type === 'single_choice' ||
      question.type === 'multi_choice' ||
      question.type === 'true_false'
    ) {
      return answer
        .map((value) => question.options?.[Number(value)] ?? `#${value}`)
        .join(', ');
    }
    return answer.join(' → ');
  }
  return String(answer ?? '');
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('vi-VN');
}

export const DialogueQuizView: React.FC<DialogueQuizViewProps> = ({
  questions,
  ownerId,
  lessonId,
  canSubmit = true,
}) => {
  const [answers, setAnswers] = useState<Record<number, AnswerValue>>(() =>
    initialAnswers(questions)
  );
  const [result, setResult] = useState<AttemptResult | null>(null);
  const [history, setHistory] = useState<DialogueAttempt[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const questionsKey = useMemo(() => JSON.stringify(questions), [questions]);

  const loadHistory = useCallback(async () => {
    if (!canSubmit) return;
    try {
      const list = await fetchDialogueAttempts(ownerId, lessonId, 'questions');
      setHistory(list);
    } catch {
      // Lịch sử là tuỳ chọn; không chặn màn hình làm bài.
    }
  }, [ownerId, lessonId, canSubmit]);

  useEffect(() => {
    setAnswers(initialAnswers(questions));
    setResult(null);
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questionsKey]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);
  const setAnswer = (id: number, value: AnswerValue) => {
    setAnswers((prev) => ({ ...prev, [id]: value }));
  };

  const toggleMulti = (id: number, index: number) => {
    setAnswers((prev) => {
      const current = Array.isArray(prev[id]) ? (prev[id] as number[]) : [];
      const next = current.includes(index)
        ? current.filter((value) => value !== index)
        : [...current, index];
      return { ...prev, [id]: next };
    });
  };

  const moveOrder = (id: number, index: number, direction: -1 | 1) => {
    setAnswers((prev) => {
      const current = Array.isArray(prev[id]) ? [...(prev[id] as string[])] : [];
      const target = index + direction;
      if (target < 0 || target >= current.length) return prev;
      [current[index], current[target]] = [current[target], current[index]];
      return { ...prev, [id]: current };
    });
  };

  const handleSubmit = async () => {
    if (questions.length === 0 || busy) return;
    setBusy(true);
    setError('');
    try {
      const payload: DialogueAnswerInput[] = questions.map((question) => ({
        questionId: question.id,
        value: answers[question.id] ?? (question.type === 'ordering' ? [] : ''),
      }));
      const data = await submitDialogueAttempt(ownerId, lessonId, payload);
      setResult(data.result);
      loadHistory();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không chấm được bài. Kiểm tra kết nối API.');
    } finally {
      setBusy(false);
    }
  };

  const resultFor = (id: number): QuestionGradeResult | undefined =>
    result?.results.find((row) => row.questionId === id);

  if (questions.length === 0) {
    return (
      <div className="empty-state-card" style={{ textAlign: 'center', padding: 40 }}>
        <h2 style={{ color: 'var(--primary)', marginBottom: 8 }}>Chưa có câu hỏi</h2>
        <p style={{ color: 'var(--text-muted)' }}>
          Chủ bài cần soạn câu hỏi trước khi làm bài.
        </p>
      </div>
    );
  }

  return (
    <section className="dialogue-quiz">
      {result && (
        <div className="dq-result-card">
          <div className="dq-result-score">
            <span className="dq-result-pct">{result.percent}%</span>
            <span className="dq-result-raw">
              {result.score}/{result.maxScore} điểm
            </span>
          </div>
          <p className="dq-result-note">
            {result.percent >= 80
              ? 'Xuất sắc! Bạn nắm khá tốt nội dung hội thoại.'
              : result.percent >= 50
                ? 'Khá tốt — xem lại các câu sai bên dưới nhé.'
                : 'Hãy đọc lại hội thoại và thử lại.'}
          </p>
        </div>
      )}

      {error && <div className="auth-message error">{error}</div>}

      <ol className="dq-list">
        {questions.map((question, index) => {
          const graded = resultFor(question.id);
          const value = answers[question.id];
          const options = question.options || [];
          return (
            <li
              key={question.id}
              className={`dq-card ${
                graded && graded.graded ? (graded.correct ? 'dq-correct' : 'dq-wrong') : ''
              }`}
            >
              <div className="dq-card-head">
                <span className="qb-index">Câu {index + 1}</span>
                <span className="dq-points">{question.points ?? 10} điểm</span>
                {graded && graded.graded && (
                  <span className={`dq-badge ${graded.correct ? 'ok' : 'bad'}`}>
                    {graded.correct ? '✅ Đúng' : '❌ Sai'}
                  </span>
                )}
                {graded && !graded.graded && <span className="dq-badge pending">⏳ Chờ AI chấm</span>}
              </div>
              <p className="dq-prompt">{question.prompt}</p>

              {(question.type === 'single_choice' ||
                question.type === 'multi_choice' ||
                question.type === 'true_false') && (
                <div className="dq-options">
                  {options.map((option, optionIndex) => {
                    const checked =
                      question.type === 'multi_choice'
                        ? Array.isArray(value) && (value as number[]).includes(optionIndex)
                        : Array.isArray(value) && (value as number[])[0] === optionIndex;
                    return (
                      <label
                        key={optionIndex}
                        className={`dq-option ${checked ? 'selected' : ''}`}
                      >
                        <input
                          type={question.type === 'multi_choice' ? 'checkbox' : 'radio'}
                          name={`dq-${question.id}`}
                          checked={checked}
                          disabled={Boolean(result)}
                          onChange={() =>
                            question.type === 'multi_choice'
                              ? toggleMulti(question.id, optionIndex)
                              : setAnswer(question.id, [optionIndex])
                          }
                        />
                        <span>{option || `Lựa chọn ${optionIndex + 1}`}</span>
                      </label>
                    );
                  })}
                </div>
              )}

              {question.type === 'fill_blank' && (
                <AppTextField
                  type="text"
                  fullWidth
                  value={typeof value === 'string' ? value : ''}
                  placeholder="Nhập đáp án..."
                  disabled={Boolean(result)}
                  onChange={(e) => setAnswer(question.id, e.target.value)}
                />
              )}

              {question.type === 'short_answer' && (
                <AppTextField
                  fullWidth
                  multiline
                  minRows={3}
                  value={typeof value === 'string' ? value : ''}
                  placeholder="Trả lời bằng tiếng Việt hoặc tiếng Trung..."
                  disabled={Boolean(result)}
                  onChange={(e) => setAnswer(question.id, e.target.value)}
                />
              )}

              {question.type === 'ordering' && (
                <ol className="dq-order-list">
                  {(Array.isArray(value) ? (value as string[]) : []).map((item, itemIndex) => (
                    <li key={`${item}-${itemIndex}`} className="dq-order-item">
                      <span>{item || `Mục ${itemIndex + 1}`}</span>
                      {!result && (
                        <span className="dq-order-actions">
                          <AppButton
                            type="button"
                            className="btn"
                            onClick={() => moveOrder(question.id, itemIndex, -1)}
                            disabled={itemIndex === 0}
                          >
                            ↑
                          </AppButton>
                          <AppButton
                            type="button"
                            className="btn"
                            onClick={() => moveOrder(question.id, itemIndex, 1)}
                            disabled={itemIndex === options.length - 1}
                          >
                            ↓
                          </AppButton>
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
              )}

              {result && graded && (
                <div className="dq-feedback">
                  {graded.graded && !graded.correct && (
                    <p>
                      <strong>Đáp án đúng:</strong> {formatAnswer(question)}
                    </p>
                  )}
                  {question.explanation && <p>{question.explanation}</p>}
                  {graded.feedback && <p>{graded.feedback}</p>}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      <div className="dq-actions">
        {!canSubmit ? (
          <p className="dq-guest-hint">🔒 Đăng nhập để chấm điểm và lưu lịch sử làm bài.</p>
        ) : !result ? (
          <AppButton type="button" className="btn btn-primary" onClick={handleSubmit} disabled={busy}>
            {busy ? 'Đang chấm…' : '✅ Chấm điểm'}
          </AppButton>
        ) : (
          <AppButton
            type="button"
            className="btn"
            onClick={() => {
              setResult(null);
              setAnswers(initialAnswers(questions));
            }}
          >
            🔄 Làm lại
          </AppButton>
        )}
      </div>

      {history.length > 0 && (
        <div className="dq-history">
          <h3>📊 Lịch sử</h3>
          <ul>
            {history.slice(0, 5).map((attempt) => (
              <li key={attempt.id}>
                <span>{formatDate(attempt.createdAt)}</span>
                <strong>{attempt.score === null ? '—' : `${Math.round(attempt.score)}%`}</strong>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
};
