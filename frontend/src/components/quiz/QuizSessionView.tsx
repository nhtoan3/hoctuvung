import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AuthUser,
  QuizAttemptSummary,
  QuizQuestion,
  QuizSession,
  QuizSessionMode,
  ReadingPassage,
} from '../../types';
import {
  createQuizSession,
  fetchQuizAttempts,
  fetchQuizSession,
  generateQuizReadingPassage,
  submitQuizSession,
} from '../../utils/apiClient';
import { PassageReader } from '../reading/PassageReader';
import { AppButton } from '../../ui/AppButton';
import { AppSelect } from '../../ui/AppSelect';
import {
  loadStoredReadingModel,
  ReadingModelSelect,
  resolveValidReadingModel,
  saveStoredReadingModel,
  useReadingModels,
} from '../reading/ReadingModelSelect';

const QUIZ_COUNTS = [20, 30, 50];
const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

const MODE_OPTIONS = [
  { value: 'mcq', label: '🧠 Trắc nghiệm — trộn hai hướng Hán ↔ Nghĩa' },
  { value: 'ordering', label: '🧩 Sắp xếp câu Hán tự (AI biên câu)' },
];

interface QuizSessionViewProps {
  user: AuthUser | null;
  onRequestLogin: () => void;
  onPlayAudio: (text: string) => void;
}

function modeLabel(mode: QuizSessionMode): string {
  return mode === 'ordering' ? 'Sắp xếp câu' : 'Trắc nghiệm';
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('vi-VN');
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

/**
 * Màn hình quiz tổng hợp: cấu hình số câu/hình thức, làm bài từ toàn bộ
 * bài học của user, nộp để server chấm và lưu lịch sử xem lại.
 */
export const QuizSessionView: React.FC<QuizSessionViewProps> = ({
  user,
  onRequestLogin,
  onPlayAudio,
}) => {
  const [phase, setPhase] = useState<'setup' | 'playing' | 'done'>('setup');
  const [count, setCount] = useState(20);
  const [mode, setMode] = useState<QuizSessionMode>('mcq');
  const [model, setModel] = useState<string>(() => loadStoredReadingModel());
  const { models, defaultModel } = useReadingModels(Boolean(user));

  const [session, setSession] = useState<QuizSession | null>(null);
  const [createMeta, setCreateMeta] = useState<{ poolSize: number; requestedCount: number } | null>(
    null
  );
  const [mcqAnswers, setMcqAnswers] = useState<Record<number, number | null>>({});
  const [orderSelections, setOrderSelections] = useState<Record<number, number[]>>({});
  const [history, setHistory] = useState<QuizAttemptSummary[]>([]);
  const [historyError, setHistoryError] = useState('');

  const [busyCreating, setBusyCreating] = useState(false);
  const [readingPassage, setReadingPassage] = useState<ReadingPassage | null>(null);
  const [readingMeta, setReadingMeta] = useState<{ poolSize: number; usedWordCount: number } | null>(
    null
  );
  const [readingBusy, setReadingBusy] = useState(false);
  const [readingError, setReadingError] = useState('');
  const [busySubmitting, setBusySubmitting] = useState(false);
  const [busyReviewId, setBusyReviewId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (models.length > 0) {
      setModel((prev) => resolveValidReadingModel(prev, models));
    }
  }, [models]);

  // Đổi tài khoản/đăng xuất: xoá lượt đang làm và lịch sử của tài khoản cũ.
  useEffect(() => {
    if (user) return;
    setPhase('setup');
    setSession(null);
    setCreateMeta(null);
    setMcqAnswers({});
    setOrderSelections({});
    setHistory([]);
    setHistoryError('');
    setReadingPassage(null);
    setReadingMeta(null);
    setReadingBusy(false);
    setReadingError('');
    setError('');
    setNotice('');
  }, [user]);

  const loadHistory = useCallback(async () => {
    if (!user) return;
    try {
      setHistory(await fetchQuizAttempts());
      setHistoryError('');
    } catch (err) {
      setHistory([]);
      setHistoryError(
        `${errorMessage(err, 'Không tải được lịch sử quiz.')} Nếu đây là lần đầu dùng quiz tổng hợp, hãy chạy file supabase-quiz-attempts.sql trong Supabase SQL Editor.`
      );
    }
  }, [user]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const handleModelChange = useCallback((next: string) => {
    setModel(next);
    saveStoredReadingModel(next);
  }, []);

  const answeredCount = useMemo(() => {
    if (!session) return 0;
    return session.questions.reduce((sum, question) => {
      if (question.type === 'mcq') {
        return sum + (mcqAnswers[question.id] !== undefined && mcqAnswers[question.id] !== null ? 1 : 0);
      }
      const selected = orderSelections[question.id] || [];
      return sum + (selected.length === (question.pieces?.length ?? 0) && selected.length > 0 ? 1 : 0);
    }, 0);
  }, [session, mcqAnswers, orderSelections]);

  const resetToSetup = useCallback(() => {
    setPhase('setup');
    setSession(null);
    setCreateMeta(null);
    setMcqAnswers({});
    setOrderSelections({});
    setError('');
    setNotice('');
  }, []);

  const handleCreate = useCallback(async () => {
    if (!user || busyCreating) return;
    setBusyCreating(true);
    setError('');
    setNotice('');
    try {
      const data = await createQuizSession({
        count,
        mode,
        ...(mode === 'ordering' && model ? { model } : {}),
      });
      setSession(data.session);
      setCreateMeta({ poolSize: data.poolSize, requestedCount: data.requestedCount });
      setMcqAnswers({});
      setOrderSelections({});
      setPhase('playing');
      if (data.questionCount < data.requestedCount) {
        setNotice(
          `Kho từ của bạn có ${data.poolSize} từ khác nhau nên lượt này gồm ${data.questionCount} câu thay vì ${data.requestedCount} câu đã chọn.`
        );
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(errorMessage(err, 'Không tạo được lượt quiz. Kiểm tra kết nối API.'));
    } finally {
      setBusyCreating(false);
    }
  }, [user, busyCreating, count, mode, model]);

  // Sinh đoạn văn dài (200–300 chữ Hán) từ toàn bộ kho từ của user và đọc ngay tại màn Quiz.
  const handleGenerateReading = useCallback(async () => {
    if (!user || readingBusy) return;
    setReadingBusy(true);
    setReadingError('');
    setReadingPassage(null);
    setReadingMeta(null);
    try {
      const data = await generateQuizReadingPassage(model || undefined);
      setReadingPassage(data.passage);
      setReadingMeta({ poolSize: data.poolSize, usedWordCount: data.usedWordCount });
    } catch (err) {
      setReadingError(errorMessage(err, 'Không tạo được đoạn văn. Kiểm tra kết nối API.'));
    } finally {
      setReadingBusy(false);
    }
  }, [user, readingBusy, model]);

  const buildAnswers = useCallback((): unknown[] => {
    if (!session) return [];
    return session.questions.map((question) => {
      if (question.type === 'mcq') return mcqAnswers[question.id] ?? null;
      return (orderSelections[question.id] || [])
        .map((pieceIndex) => question.pieces?.[pieceIndex] ?? '')
        .filter(Boolean);
    });
  }, [session, mcqAnswers, orderSelections]);

  const handleSubmit = useCallback(async () => {
    if (!session || busySubmitting) return;
    setBusySubmitting(true);
    setError('');
    try {
      const data = await submitQuizSession(session.id, buildAnswers());
      setSession(data.session);
      setPhase('done');
      void loadHistory();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(errorMessage(err, 'Không nộp được bài. Kiểm tra kết nối API.'));
    } finally {
      setBusySubmitting(false);
    }
  }, [session, busySubmitting, buildAnswers, loadHistory]);

  const handleReview = useCallback(async (summary: QuizAttemptSummary) => {
    setBusyReviewId(summary.id);
    setError('');
    try {
      const full = await fetchQuizSession(summary.id);
      setSession(full);
      setCreateMeta(null);
      setPhase('done');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(errorMessage(err, 'Không mở được lượt quiz đã lưu.'));
    } finally {
      setBusyReviewId(null);
    }
  }, []);

  const addPiece = (questionId: number, pieceIndex: number) => {
    setOrderSelections((prev) => {
      const current = prev[questionId] || [];
      if (current.includes(pieceIndex)) return prev;
      return { ...prev, [questionId]: [...current, pieceIndex] };
    });
  };

  const removePieceAt = (questionId: number, position: number) => {
    setOrderSelections((prev) => {
      const current = prev[questionId] || [];
      return { ...prev, [questionId]: current.filter((_, idx) => idx !== position) };
    });
  };

  const renderPlayingQuestion = (question: QuizQuestion, index: number) => {
    if (question.type === 'mcq') {
      const selected = mcqAnswers[question.id];
      const isHanziToMeaning = question.direction === 'hanzi-to-meaning';
      return (
        <li key={question.id} className="quiz-question-card">
          <div className="quiz-question-head">
            <span className="qb-index">Câu {index + 1}</span>
            <span className="quiz-q-type">
              {isHanziToMeaning ? 'Hán tự → Chọn nghĩa' : 'Nghĩa → Chọn Hán tự'}
            </span>
            {isHanziToMeaning && question.prompt && (
              <button
                type="button"
                className="quiz-audio-btn"
                onClick={() => onPlayAudio(question.prompt || '')}
                aria-label="Nghe câu hỏi"
                title="Nghe"
              >
                🔊
              </button>
            )}
          </div>
          <p className="quiz-prompt">
            {question.prompt}
            {question.promptPinyin && <span className="quiz-prompt-pinyin">{question.promptPinyin}</span>}
          </p>
          <div className="quiz-options">
            {(question.options || []).map((option, optionIndex) => (
              <button
                key={`${optionIndex}-${option}`}
                type="button"
                className={`quiz-option ${selected === optionIndex ? 'selected' : ''}`}
                onClick={() => setMcqAnswers((prev) => ({ ...prev, [question.id]: optionIndex }))}
              >
                <span className="quiz-option-letter">{OPTION_LETTERS[optionIndex] || optionIndex + 1}</span>
                <span>{option}</span>
              </button>
            ))}
          </div>
        </li>
      );
    }

    const pieces = question.pieces || [];
    const selectedIndices = orderSelections[question.id] || [];
    return (
      <li key={question.id} className="quiz-question-card">
        <div className="quiz-question-head">
          <span className="qb-index">Câu {index + 1}</span>
          <span className="quiz-q-type">🧩 Sắp xếp thành câu</span>
          {question.targetWord?.meaning && (
            <span className="quiz-q-hint">Gợi ý nghĩa: {question.targetWord.meaning}</span>
          )}
        </div>
        <div className="quiz-order-answer" aria-label="Câu đang xếp">
          {selectedIndices.length === 0 ? (
            <span className="quiz-order-placeholder">Chạm các miếng ở dưới để xếp thành câu…</span>
          ) : (
            selectedIndices.map((pieceIndex, position) => (
              <button
                key={`${pieceIndex}-${position}`}
                type="button"
                className="quiz-piece is-selected"
                onClick={() => removePieceAt(question.id, position)}
                title="Chạm để gỡ miếng này"
              >
                {pieces[pieceIndex]}
              </button>
            ))
          )}
        </div>
        <div className="quiz-piece-bank" aria-label="Các miếng ghép">
          {pieces.map((piece, pieceIndex) => {
            const used = selectedIndices.includes(pieceIndex);
            return (
              <button
                key={`${pieceIndex}-${piece}`}
                type="button"
                className={`quiz-piece ${used ? 'is-used' : ''}`}
                disabled={used}
                onClick={() => addPiece(question.id, pieceIndex)}
              >
                {piece}
              </button>
            );
          })}
        </div>
      </li>
    );
  };

  const renderReviewQuestion = (question: QuizQuestion, index: number) => {
    const result = session?.detail?.results.find((row) => row.index === index);
    const userAnswer = session?.answers?.[index];
    const badge = result ? (
      <span className={`quiz-badge ${result.correct ? 'ok' : 'bad'}`}>
        {result.correct ? '✅ Đúng' : '❌ Sai'}
      </span>
    ) : null;

    if (question.type === 'mcq') {
      const chosen = typeof userAnswer === 'number' ? userAnswer : null;
      return (
        <li
          key={question.id}
          className={`quiz-question-card ${result ? (result.correct ? 'is-correct' : 'is-wrong') : ''}`}
        >
          <div className="quiz-question-head">
            <span className="qb-index">Câu {index + 1}</span>
            <span className="quiz-q-type">
              {question.direction === 'hanzi-to-meaning' ? 'Hán tự → Chọn nghĩa' : 'Nghĩa → Chọn Hán tự'}
            </span>
            {badge}
          </div>
          <p className="quiz-prompt">
            {question.prompt}
            {question.promptPinyin && (
              <span className="quiz-prompt-pinyin">{question.promptPinyin}</span>
            )}
          </p>
          <div className="quiz-options">
            {(question.options || []).map((option, optionIndex) => {
              const classes = [
                'quiz-option',
                optionIndex === question.correctIndex ? 'is-correct' : '',
                optionIndex === chosen && optionIndex !== question.correctIndex ? 'is-wrong' : '',
                optionIndex === chosen ? 'selected' : '',
              ]
                .filter(Boolean)
                .join(' ');
              return (
                <button key={`${optionIndex}-${option}`} type="button" className={classes} disabled>
                  <span className="quiz-option-letter">{OPTION_LETTERS[optionIndex] || optionIndex + 1}</span>
                  <span>{option}</span>
                </button>
              );
            })}
          </div>
          <div className="quiz-review-note">
            <span>
              Đáp án đúng: <strong>{question.answerHanzi}</strong>
              {question.answerPinyin ? ` (${question.answerPinyin})` : ''} — {question.answerMeaning}
            </span>
            {question.answerHanzi && (
              <button
                type="button"
                className="quiz-audio-btn"
                onClick={() => onPlayAudio(question.answerHanzi || '')}
                aria-label="Nghe đáp án"
                title="Nghe"
              >
                🔊
              </button>
            )}
          </div>
        </li>
      );
    }

    const userTokens = Array.isArray(userAnswer) ? userAnswer.map((value) => String(value ?? '')) : [];
    return (
      <li
        key={question.id}
        className={`quiz-question-card ${result ? (result.correct ? 'is-correct' : 'is-wrong') : ''}`}
      >
        <div className="quiz-question-head">
          <span className="qb-index">Câu {index + 1}</span>
          <span className="quiz-q-type">🧩 Sắp xếp thành câu</span>
          {badge}
          {question.sentence && (
            <button
              type="button"
              className="quiz-audio-btn"
              onClick={() => onPlayAudio(question.sentence || '')}
              aria-label="Nghe câu đúng"
              title="Nghe"
            >
              🔊
            </button>
          )}
        </div>
        {userTokens.length > 0 && (
          <div className="quiz-order-answer is-readonly" aria-label="Câu bạn đã xếp">
            {userTokens.map((token, tokenIndex) => (
              <span key={`${token}-${tokenIndex}`} className="quiz-piece is-selected">
                {token}
              </span>
            ))}
          </div>
        )}
        <div className="quiz-review-answer">
          <p className="quiz-review-sentence">{question.sentence}</p>
          {question.pinyin && <p className="quiz-review-pinyin">{question.pinyin}</p>}
          {question.meaning && <p className="quiz-review-meaning">{question.meaning}</p>}
          {!result?.correct && (question.tokens?.length ?? 0) > 0 && (
            <div className="quiz-order-answer is-readonly" aria-label="Thứ tự đúng">
              {(question.tokens || []).map((token, tokenIndex) => (
                <span key={`${token}-${tokenIndex}`} className="quiz-piece">
                  {token}
                </span>
              ))}
            </div>
          )}
        </div>
      </li>
    );
  };

  if (!user) {
    return (
      <div className="empty-state-card quiz-login-card">
        <h2 style={{ color: 'var(--primary)', marginBottom: 8 }}>🎯 Quiz tổng hợp</h2>
        <p style={{ color: 'var(--text-muted)', marginBottom: 16 }}>
          Đăng nhập để làm quiz trắc nghiệm và sắp xếp câu từ toàn bộ từ vựng trong các bài học của
          bạn, tạo đoạn văn luyện đọc dài 200–300 chữ từ toàn bộ kho từ, đồng thời lưu lịch sử và
          điểm mỗi lượt.
        </p>
        <AppButton className="btn btn-primary" onClick={onRequestLogin}>
          👤 Đăng nhập
        </AppButton>
      </div>
    );
  }

  if (phase === 'playing' && session) {
    const total = session.questions.length;
    const progress = total > 0 ? Math.round((answeredCount / total) * 100) : 0;
    return (
      <section className="quiz-session-view">
        <div className="quiz-play-head">
          <h2>🎯 {modeLabel(session.mode)} — {total} câu</h2>
          <span>
            Đã trả lời {answeredCount}/{total} câu
          </span>
          <div className="quiz-progress" aria-hidden="true">
            <div className="quiz-progress-bar" style={{ width: `${progress}%` }} />
          </div>
        </div>
        {createMeta && createMeta.poolSize < createMeta.requestedCount && notice && (
          <div className="info-banner warn">
            <span>⚠️ {notice}</span>
          </div>
        )}
        {error && (
          <div className="auth-message error" role="alert">
            {error}
          </div>
        )}
        <ol className="quiz-question-list">
          {session.questions.map((question, index) => renderPlayingQuestion(question, index))}
        </ol>
        <div className="quiz-actions">
          <AppButton type="button" className="btn" onClick={resetToSetup} disabled={busySubmitting}>
            ↩ Bỏ lượt này
          </AppButton>
          <AppButton
            type="button"
            className="btn btn-primary"
            onClick={handleSubmit}
            disabled={busySubmitting}
          >
            {busySubmitting ? '⏳ Đang chấm…' : `✅ Nộp bài (${answeredCount}/${total})`}
          </AppButton>
        </div>
      </section>
    );
  }

  if (phase === 'done' && session) {
    const detail = session.detail;
    const percent = detail?.percent ?? session.score ?? 0;
    const correctCount = detail?.score ?? 0;
    const total = detail?.total ?? session.questionCount;
    return (
      <section className="quiz-session-view">
        <div className="quiz-result-card">
          <div className="quiz-result-score">
            <span className="quiz-result-pct">{percent}%</span>
            <span className="quiz-result-raw">
              Đúng {correctCount}/{total} câu
            </span>
          </div>
          <p className="quiz-result-note">
            {percent >= 80
              ? 'Xuất sắc! Bạn nắm khá tốt từ vựng của mình.'
              : percent >= 50
                ? 'Khá tốt — xem lại các câu sai bên dưới nhé.'
                : 'Hãy ôn lại các từ sai bên dưới rồi thử lượt mới.'}
          </p>
          <p className="quiz-result-meta">
            {modeLabel(session.mode)} • {session.requestedCount} câu đã chọn
            {session.model ? ` • 🤖 ${session.model}` : ''} • {formatDate(session.submittedAt || session.createdAt)}
          </p>
          <div className="quiz-actions">
            <AppButton type="button" className="btn btn-primary" onClick={resetToSetup}>
              🎯 Làm lượt mới
            </AppButton>
          </div>
        </div>
        {error && (
          <div className="auth-message error" role="alert">
            {error}
          </div>
        )}
        <ol className="quiz-question-list">
          {session.questions.map((question, index) => renderReviewQuestion(question, index))}
        </ol>
      </section>
    );
  }

  return (
    <section className="quiz-session-view">
      <div className="quiz-head">
        <h1>🎯 Quiz tổng hợp</h1>
        <p className="subtitle">
          Ôn tập từ toàn bộ bài học của bạn: chọn số câu và hình thức, làm xong nộp bài để xem điểm
          và lưu vào lịch sử — hoặc tạo ngay đoạn văn luyện đọc dài 200–300 chữ từ toàn bộ kho từ
          ở thẻ bên dưới.
        </p>
      </div>

      {error && (
        <div className="auth-message error" role="alert">
          {error}
        </div>
      )}

      <div className="quiz-setup-card">
        <div className="quiz-setup-row">
          <span className="quiz-setup-label">Số câu:</span>
          <div className="quiz-count-row" role="group" aria-label="Chọn số câu">
            {QUIZ_COUNTS.map((value) => (
              <button
                key={value}
                type="button"
                className={`quiz-count-btn ${count === value ? 'active' : ''}`}
                disabled={busyCreating}
                aria-pressed={count === value}
                onClick={() => setCount(value)}
              >
                {value} câu
              </button>
            ))}
          </div>
        </div>

        <div className="quiz-setup-row">
          <span className="quiz-setup-label">Hình thức:</span>
          <AppSelect
            className="quiz-mode-control"
            value={mode}
            options={MODE_OPTIONS}
            onChange={(value) => setMode(value as QuizSessionMode)}
            disabled={busyCreating}
            aria-label="Chọn hình thức quiz"
          />
        </div>

        {mode === 'ordering' && (
          <div className="quiz-setup-row">
            <ReadingModelSelect
              value={model}
              onChange={handleModelChange}
              models={models}
              defaultModel={defaultModel}
              disabled={busyCreating}
            />
          </div>
        )}

        <p className="quiz-hint">
          {mode === 'mcq'
            ? 'Trắc nghiệm trộn hai hướng: thấy chữ Hán chọn nghĩa tiếng Việt, và thấy nghĩa chọn chữ Hán. Đáp án đúng luôn lấy từ các bài của bạn.'
            : 'AI biên một câu tự nhiên quanh mỗi từ được chọn (chỉ dùng từ trong bài của bạn), xáo các miếng ghép để bạn xếp lại thành câu. Lượt 50 câu có thể mất một lúc khi tạo.'}
        </p>

        <AppButton
          type="button"
          className="btn btn-primary"
          onClick={handleCreate}
          disabled={busyCreating}
        >
          {busyCreating ? '⏳ Đang tạo lượt quiz…' : '🚀 Bắt đầu làm quiz'}
        </AppButton>
        {busyCreating && mode === 'ordering' && (
          <span className="quiz-hint">AI đang biên các câu sắp xếp từ các từ của bạn…</span>
        )}
      </div>

      <div className="quiz-setup-card">
        <h3 style={{ color: 'var(--primary)', marginBottom: 6 }}>📖 Đoạn văn từ tất cả bài của tôi</h3>
        <p className="quiz-hint">
          AI viết một đoạn văn dài khoảng 200–300 chữ Hán chỉ dùng từ vựng trong các bài của bạn
          (không cần chọn từ tay), kèm pinyin, nghĩa, 5 câu hỏi kiểm tra hiểu và AI chấm câu trả
          lời — giống tab Luyện đọc nhưng không phải chọn từng từ. Đoạn đã tạo cũng xuất hiện ở
          mục “Đoạn văn của tôi”.
        </p>
        <div className="quiz-setup-row">
          <ReadingModelSelect
            value={model}
            onChange={handleModelChange}
            models={models}
            defaultModel={defaultModel}
            disabled={readingBusy}
          />
        </div>
        {readingError && (
          <div className="auth-message error" role="alert">
            {readingError}
          </div>
        )}
        <AppButton
          type="button"
          className="btn btn-primary"
          onClick={handleGenerateReading}
          disabled={readingBusy}
        >
          {readingBusy ? '⏳ Đang tạo đoạn văn (có thể mất một lúc)…' : '📖 Tạo đoạn văn 200–300 chữ'}
        </AppButton>
        {readingMeta && (
          <p className="quiz-hint">
            Kho từ của bạn: {readingMeta.poolSize} từ khác nhau
            {readingMeta.usedWordCount < readingMeta.poolSize
              ? ` — đoạn này lấy mẫu ${readingMeta.usedWordCount} từ đưa vào prompt, phạm vi từ cho phép vẫn là toàn bộ kho`
              : ' — đoạn này dùng toàn bộ kho từ'}
            .
          </p>
        )}
        {readingPassage && (
          <div style={{ marginTop: 16 }}>
            <PassageReader
              passage={readingPassage}
              onPlayAudio={onPlayAudio}
              isOwn
              canGrade={Boolean(user)}
              onRequestLogin={onRequestLogin}
            />
          </div>
        )}
      </div>

      <div className="quiz-history">
        <h3>🕘 Lịch sử làm quiz</h3>
        {historyError && <p className="quiz-hint">{historyError}</p>}
        {!historyError && history.length === 0 && (
          <p className="quiz-hint">Chưa có lượt nào đã nộp. Làm thử một lượt để xem điểm ở đây.</p>
        )}
        <div className="quiz-history-list">
          {history.map((item) => (
            <button
              key={item.id}
              type="button"
              className="quiz-history-item"
              disabled={busyReviewId === item.id}
              onClick={() => handleReview(item)}
            >
              <span className="quiz-history-main">
                <strong>{modeLabel(item.mode)}</strong>
                <span>
                  {item.questionCount} câu • {formatDate(item.submittedAt || item.createdAt)}
                  {item.model ? ` • ${item.model}` : ''}
                </span>
              </span>
              <span className="quiz-history-score">{item.score ?? '—'}%</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
};
