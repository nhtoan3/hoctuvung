import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AuthUser,
  QuizAttemptSummary,
  QuizQuestion,
  QuizReadingPassage,
  QuizSession,
  QuizSessionMode,
  QuizSet,
} from '../../types';
import {
  createQuizSession,
  fetchQuizAttempts,
  fetchQuizSession,
  submitQuizSession,
} from '../../utils/apiClient';
import { AppButton } from '../../ui/AppButton';
import { AppTextField } from '../../ui/AppTextField';
import { LoadingOverlay } from '../LoadingOverlay';
import { PageHeader } from '../PageHeader';
import { QuizLibraryView } from './QuizLibraryView';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

interface QuizSessionViewProps {
  user: AuthUser | null;
  onRequestLogin: () => void;
  onPlayAudio: (text: string) => void;
}

function modeLabel(mode: QuizSessionMode): string {
  if (mode === 'ordering') return 'Sắp xếp câu';
  if (mode === 'translation') return 'Tự luận dịch Hán ↔ Nghĩa';
  if (mode === 'reading') return 'Đoạn văn đọc hiểu';
  if (mode === 'mixed') return 'Trộn nhiều dạng';
  return 'Trắc nghiệm';
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('vi-VN');
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

/** Khối đoạn văn đọc hiểu của lượt quiz: chỉ hiện chữ Hán, không pinyin/không dịch nghĩa. */
const QuizReadingBlock: React.FC<{
  passage: QuizReadingPassage;
  onPlayAudio: (text: string) => void;
}> = ({ passage, onPlayAudio }) => (
  <article className="reading-result passage-reader quiz-reading-block">
    <header className="reading-result-head">
      <div className="passage-reader-headline">
        <div className="passage-reader-titlewrap">
          <h4>📖 {passage.title || 'Đoạn văn đọc hiểu'}</h4>
        </div>
      </div>
      <p className="reading-result-meta">
        {passage.sentences.length} câu • đọc kỹ rồi trả lời các câu hỏi đọc hiểu bên dưới
      </p>
    </header>
    <ol className="reading-sentences">
      {passage.sentences.map((sentence, index) => (
        <li className="reading-sentence" key={`${passage.id}-${index}`}>
          <div className="reading-sentence-main">
            <p className="reading-hanzi">{sentence.hanzi}</p>
          </div>
          <AppButton
            className="btn reading-play"
            title="Nghe câu này"
            aria-label="Nghe câu này"
            onClick={() => onPlayAudio(sentence.hanzi)}
          >
            🔊
          </AppButton>
        </li>
      ))}
    </ol>
  </article>
);

/**
 * Màn hình quiz tổng hợp: thư viện folder + bài quiz lưu sẵn cấu hình (giống
 * "Bài học của tôi"), làm bài từ toàn bộ bài học của user cho 4 dạng câu hỏi,
 * nộp để server chấm và lưu lịch sử xem lại.
 */
export const QuizSessionView: React.FC<QuizSessionViewProps> = ({
  user,
  onRequestLogin,
  onPlayAudio,
}) => {
  const [phase, setPhase] = useState<'idle' | 'playing' | 'done'>('idle');

  const [session, setSession] = useState<QuizSession | null>(null);
  const [activeSet, setActiveSet] = useState<QuizSet | null>(null);
  const [createMeta, setCreateMeta] = useState<{ poolSize: number; requestedCount: number } | null>(
    null
  );
  const [mcqAnswers, setMcqAnswers] = useState<Record<number, number | null>>({});
  const [orderSelections, setOrderSelections] = useState<Record<number, number[]>>({});
  const [textAnswers, setTextAnswers] = useState<Record<number, string>>({});
  const [history, setHistory] = useState<QuizAttemptSummary[]>([]);
  const [historyError, setHistoryError] = useState('');

  const [busyCreating, setBusyCreating] = useState(false);
  const [startingInfo, setStartingInfo] = useState<{
    name: string;
    model: string;
    generatingAi: boolean;
  } | null>(null);
  const [busySubmitting, setBusySubmitting] = useState(false);
  const [busyReviewId, setBusyReviewId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [expanded, setExpanded] = useState(false);

  // Đổi tài khoản/đăng xuất: xoá lượt đang làm và lịch sử của tài khoản cũ.
  useEffect(() => {
    if (user) return;
    setExpanded(false);
    setPhase('idle');
    setSession(null);
    setActiveSet(null);
    setCreateMeta(null);
    setMcqAnswers({});
    setOrderSelections({});
    setTextAnswers({});
    setHistory([]);
    setHistoryError('');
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

  // Tự thoát toàn màn hình khi không còn ở trạng thái đang làm bài.
  useEffect(() => {
    if (phase !== 'playing') setExpanded(false);
  }, [phase]);

  // Khoá cuộn nền khi đang mở rộng toàn màn hình.
  useEffect(() => {
    if (!expanded || phase !== 'playing') return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [expanded, phase]);

  // Esc để thoát chế độ mở rộng (bỏ qua khi đang nộp bài hoặc có modal con đang mở).
  useEffect(() => {
    if (!expanded || phase !== 'playing') return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (busySubmitting) return;
      if (document.querySelector('.MuiDialog-root:not(.MuiModal-hidden), .modal-backdrop.open')) return;
      setExpanded(false);
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [expanded, phase, busySubmitting]);

  const answeredCount = useMemo(() => {
    if (!session) return 0;
    return session.questions.reduce((sum, question) => {
      if (question.type === 'mcq') {
        return sum + (mcqAnswers[question.id] !== undefined && mcqAnswers[question.id] !== null ? 1 : 0);
      }
      if (question.type === 'translation' || question.type === 'reading') {
        return sum + ((textAnswers[question.id] || '').trim() ? 1 : 0);
      }
      const selected = orderSelections[question.id] || [];
      return sum + (selected.length === (question.pieces?.length ?? 0) && selected.length > 0 ? 1 : 0);
    }, 0);
  }, [session, mcqAnswers, orderSelections, textAnswers]);

  const resetToSetup = useCallback(() => {
    setPhase('idle');
    setSession(null);
    setActiveSet(null);
    setCreateMeta(null);
    setMcqAnswers({});
    setOrderSelections({});
    setTextAnswers({});
    setError('');
    setNotice('');
  }, []);

  const startPlaying = useCallback(
    (
      data: {
        session: QuizSession;
        poolSize: number;
        requestedCount: number;
        questionCount: number;
      },
      set: QuizSet | null
    ) => {
      setSession(data.session);
      setActiveSet(set);
      setCreateMeta({ poolSize: data.poolSize, requestedCount: data.requestedCount });
      setMcqAnswers({});
      setOrderSelections({});
      setTextAnswers({});
      setPhase('playing');
      if (data.questionCount < data.requestedCount) {
        const hasOrdering = set?.types.includes('ordering') ?? false;
        setNotice(
          hasOrdering
            ? `Bài tập có ${data.questionCount} câu thay vì ${data.requestedCount} câu đã chọn (kho từ có ${data.poolSize} từ khác nhau, hoặc AI chưa soạn đủ câu sắp xếp).`
            : `Kho từ của bạn có ${data.poolSize} từ khác nhau nên phần bài tập có ${data.questionCount} câu thay vì ${data.requestedCount} câu đã chọn.`
        );
      } else {
        setNotice('');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    []
  );

  const handleStartSet = useCallback(
    async (set: QuizSet) => {
      if (!user || busyCreating) return;
      const usesAi = set.types.some((type) => type === 'ordering' || type === 'reading');
      // Bài quiz đã lưu sẵn bộ câu hỏi thì chỉ mở ra làm, không gọi AI soạn lại.
      const needsGeneration = !set.hasQuestions;
      setStartingInfo({
        name: set.name,
        model: set.model || 'AI mặc định',
        generatingAi: needsGeneration && usesAi,
      });
      setBusyCreating(true);
      setError('');
      setNotice('');
      try {
        const data = await createQuizSession({
          quizSetId: set.id,
          count: set.questionCount,
          types: set.types,
          ...(set.model ? { model: set.model } : {}),
        });
        startPlaying(data, set);
      } catch (err) {
        const message = errorMessage(err, 'Không tạo được lượt quiz cho bài quiz này.');
        const needsSql = /quiz_folders|quiz_sets|quiz_set_id|reading_passage|schema cache|does not exist|PGRST/i.test(
          message
        );
        setError(
          needsSql
            ? `${message} Hãy kiểm tra đã chạy các file supabase-quiz-library.sql và supabase-quiz-set-questions.sql trong Supabase SQL Editor chưa.`
            : message
        );
      } finally {
        setBusyCreating(false);
        setStartingInfo(null);
      }
    },
    [user, busyCreating, startPlaying]
  );

  const buildAnswers = useCallback((): unknown[] => {
    if (!session) return [];
    return session.questions.map((question) => {
      if (question.type === 'mcq') return mcqAnswers[question.id] ?? null;
      if (question.type === 'translation' || question.type === 'reading') {
        return (textAnswers[question.id] || '').trim();
      }
      return (orderSelections[question.id] || [])
        .map((pieceIndex) => question.pieces?.[pieceIndex] ?? '')
        .filter(Boolean);
    });
  }, [session, mcqAnswers, orderSelections, textAnswers]);

  const hasAiGrading = useMemo(
    () =>
      Boolean(
        session?.questions.some(
          (question) => question.type === 'translation' || question.type === 'reading'
        )
      ),
    [session]
  );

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
      setActiveSet(null);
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
          <p className="quiz-prompt">{question.prompt}</p>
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

    if (question.type === 'translation') {
      const isHanziToMeaning = question.direction === 'hanzi-to-meaning';
      return (
        <li key={question.id} className="quiz-question-card">
          <div className="quiz-question-head">
            <span className="qb-index">Câu {index + 1}</span>
            <span className="quiz-q-type">
              ✍️ {isHanziToMeaning ? 'Hán → Nghĩa (gõ nghĩa tiếng Việt)' : 'Nghĩa → Hán (gõ chữ Hán)'}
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
          <p className={`quiz-prompt ${isHanziToMeaning ? 'hanzi-font' : ''}`}>
            {question.prompt}
            {question.promptPinyin && <span className="quiz-prompt-pinyin">{question.promptPinyin}</span>}
          </p>
          <AppTextField
            fullWidth
            value={textAnswers[question.id] || ''}
            onChange={(e) => {
              const value = e.target.value;
              setTextAnswers((prev) => ({ ...prev, [question.id]: value }));
            }}
            placeholder={
              isHanziToMeaning ? 'Nhập nghĩa tiếng Việt của từ…' : 'Nhập chữ Hán…'
            }
            slotProps={{ htmlInput: { maxLength: 300, 'aria-label': `Câu trả lời câu ${index + 1}` } }}
          />
        </li>
      );
    }

    if (question.type === 'reading') {
      return (
        <li key={question.id} className="quiz-question-card">
          <div className="quiz-question-head">
            <span className="qb-index">Câu {index + 1}</span>
            <span className="quiz-q-type">📖 Đọc hiểu — trả lời bằng tiếng Trung</span>
          </div>
          <p className="quiz-prompt hanzi-font">{question.prompt}</p>
          <AppTextField
            fullWidth
            value={textAnswers[question.id] || ''}
            onChange={(e) => {
              const value = e.target.value;
              setTextAnswers((prev) => ({ ...prev, [question.id]: value }));
            }}
            placeholder="Nhập câu trả lời bằng tiếng Trung (chữ Hán)…"
            slotProps={{ htmlInput: { maxLength: 500, 'aria-label': `Câu trả lời câu ${index + 1}` } }}
          />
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
          <p className="quiz-prompt">{question.prompt}</p>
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
              {question.answerMeaning ? ` — ${question.answerMeaning}` : ''}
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

    if (question.type === 'translation') {
      const userText = typeof userAnswer === 'string' ? userAnswer : '';
      const isHanziToMeaning = question.direction !== 'meaning-to-hanzi';
      const expected = isHanziToMeaning
        ? question.answerMeaning || (typeof result?.correctAnswer === 'string' ? result.correctAnswer : '')
        : `${question.answerHanzi || ''}${question.answerPinyin ? ` (${question.answerPinyin})` : ''}`;
      return (
        <li
          key={question.id}
          className={`quiz-question-card ${result ? (result.correct ? 'is-correct' : 'is-wrong') : ''}`}
        >
          <div className="quiz-question-head">
            <span className="qb-index">Câu {index + 1}</span>
            <span className="quiz-q-type">
              ✍️ {isHanziToMeaning ? 'Hán → Nghĩa' : 'Nghĩa → Hán'}
            </span>
            {badge}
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
          <p className={`quiz-prompt ${isHanziToMeaning ? 'hanzi-font' : ''}`}>
            {question.prompt}
            {question.promptPinyin && (
              <span className="quiz-prompt-pinyin">{question.promptPinyin}</span>
            )}
          </p>
          <div className="quiz-text-answer">
            Bạn trả lời:{' '}
            <strong className={isHanziToMeaning ? '' : 'hanzi-font'}>
              {userText || '(bỏ trống)'}
            </strong>
          </div>
          {result?.feedback && <p className="quiz-feedback">💬 {result.feedback}</p>}
          <div className="quiz-review-note">
            <span>
              Đáp án đúng: <strong className={isHanziToMeaning ? '' : 'hanzi-font'}>{expected}</strong>
              {isHanziToMeaning && question.answerHanzi ? (
                <>
                  {' '}
                  — <span className="hanzi-font">{question.answerHanzi}</span>
                  {question.answerPinyin ? ` (${question.answerPinyin})` : ''}
                </>
              ) : null}
            </span>
          </div>
        </li>
      );
    }

    if (question.type === 'reading') {
      const userText = typeof userAnswer === 'string' ? userAnswer : '';
      const expected =
        (typeof result?.correctAnswer === 'string' ? result.correctAnswer : '') ||
        question.referenceAnswer ||
        '';
      return (
        <li
          key={question.id}
          className={`quiz-question-card ${result ? (result.correct ? 'is-correct' : 'is-wrong') : ''}`}
        >
          <div className="quiz-question-head">
            <span className="qb-index">Câu {index + 1}</span>
            <span className="quiz-q-type">📖 Đọc hiểu</span>
            {badge}
          </div>
          <p className="quiz-prompt hanzi-font">{question.prompt}</p>
          <div className="quiz-text-answer">
            Bạn trả lời: <strong className="hanzi-font">{userText || '(bỏ trống)'}</strong>
          </div>
          {result?.feedback && <p className="quiz-feedback">💬 {result.feedback}</p>}
          {expected && (
            <div className="quiz-review-note">
              <span>
                Đáp án đúng: <strong className="hanzi-font">{expected}</strong>
              </span>
            </div>
          )}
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

  /**
   * Gom đoạn văn đọc hiểu và toàn bộ câu hỏi `reading` thành một khối liền nhau
   * (đặt tại vị trí câu reading đầu tiên), các câu dạng khác giữ nguyên thứ tự gốc.
   */
  const renderQuestionBlocks = (
    renderQuestion: (question: QuizQuestion, index: number) => React.ReactNode
  ) => {
    if (!session) return null;
    const firstReadingIndex = session.questions.findIndex(
      (question) => question.type === 'reading'
    );
    const readingItems = session.questions
      .map((question, index) => ({ question, index }))
      .filter(({ question }) => question.type === 'reading')
      .map(({ question, index }) => renderQuestion(question, index));
    const readingBlock =
      session.readingPassage || readingItems.length > 0 ? (
        <section key="quiz-reading-unit" className="quiz-reading-unit">
          {session.readingPassage && (
            <QuizReadingBlock passage={session.readingPassage} onPlayAudio={onPlayAudio} />
          )}
          {readingItems.length > 0 && <ol className="quiz-question-list">{readingItems}</ol>}
        </section>
      ) : null;

    const blocks: React.ReactNode[] = [];
    let pending: React.ReactNode[] = [];
    const flushPending = () => {
      if (pending.length === 0) return;
      blocks.push(
        <ol key={`quiz-question-list-${blocks.length}`} className="quiz-question-list">
          {pending}
        </ol>
      );
      pending = [];
    };

    if (firstReadingIndex === -1 && readingBlock) blocks.push(readingBlock);
    session.questions.forEach((question, index) => {
      if (question.type === 'reading') {
        if (index === firstReadingIndex && readingBlock) {
          flushPending();
          blocks.push(readingBlock);
        }
        return;
      }
      pending.push(renderQuestion(question, index));
    });
    flushPending();
    return blocks;
  };

  if (!user) {
    return (
      <section className="quiz-session-view">
        <PageHeader
          title="🎯 Quiz tổng hợp"
          subtitle="Đăng nhập để tạo folder quiz và bài quiz chọn dạng câu hỏi (trắc nghiệm từ vựng, sắp xếp câu, đoạn văn đọc hiểu, tự luận dịch Hán ↔ Nghĩa) từ toàn bộ từ vựng trong các bài học của bạn, đồng thời lưu lịch sử và điểm mỗi lượt."
        />
        <div className="empty-state-card quiz-login-card">
          <AppButton className="btn btn-primary" onClick={onRequestLogin}>
            👤 Đăng nhập
          </AppButton>
        </div>
      </section>
    );
  }

  if (phase === 'playing' && session) {
    const total = session.questions.length;
    const progress = total > 0 ? Math.round((answeredCount / total) * 100) : 0;
    const playingContent = (
      <>
        <PageHeader
          className="quiz-play-head"
          title={`🎯 ${session.quizSetName || modeLabel(session.mode)} — ${total} câu`}
          subtitle={`Đã trả lời ${answeredCount}/${total} câu`}
          actions={
            expanded ? (
              <AppButton
                type="button"
                className="btn quiz-collapse-btn"
                onClick={() => setExpanded(false)}
                title="Thoát toàn màn hình"
              >
                ⤡ Thu nhỏ
              </AppButton>
            ) : (
              <AppButton
                type="button"
                className="btn quiz-expand-btn"
                onClick={() => setExpanded(true)}
                title="Mở rộng toàn màn hình"
              >
                ⛶ Mở rộng
              </AppButton>
            )
          }
        >
          <div className="quiz-progress" aria-hidden="true">
            <div className="quiz-progress-bar" style={{ width: `${progress}%` }} />
          </div>
        </PageHeader>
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
        {renderQuestionBlocks(renderPlayingQuestion)}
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
            {busySubmitting
              ? hasAiGrading
                ? '⏳ Đang chấm bằng AI (có thể mất vài giây)…'
                : '⏳ Đang chấm…'
              : `✅ Nộp bài (${answeredCount}/${total})`}
          </AppButton>
        </div>
      </>
    );

    return (
      <section className="quiz-session-view">
        <LoadingOverlay
          show={busySubmitting}
          label={
            hasAiGrading
              ? `🤖 ${session.model || 'AI mặc định'} đang chấm bài…`
              : 'Đang chấm bài…'
          }
        />
        {expanded
          ? createPortal(
              <div
                className="quiz-session-fullscreen"
                role="dialog"
                aria-modal="true"
                aria-label="Quiz tổng hợp toàn màn hình"
              >
                <div className="quiz-session-fullscreen-inner">{playingContent}</div>
              </div>,
              document.body
            )
          : playingContent}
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
        <LoadingOverlay
          show={busyCreating}
          label={
            startingInfo?.generatingAi
              ? `🤖 ${startingInfo.model} đang soạn câu hỏi${startingInfo.name ? ` cho “${startingInfo.name}”` : ''}…`
              : startingInfo?.name
                ? `Đang mở bài quiz “${startingInfo.name}”…`
                : 'Đang chuẩn bị bài làm…'
          }
        />
        <PageHeader
          className="quiz-result-head"
          title="🎯 Kết quả làm bài"
          subtitle={`${percent}% • Đúng ${correctCount}/${total} câu`}
        />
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
            {session.quizSetName ? `${session.quizSetName} • ` : ''}
            {modeLabel(session.mode)} • {session.requestedCount} câu đã chọn
            {session.model ? ` • 🤖 ${session.model}` : ''} • {formatDate(session.submittedAt || session.createdAt)}
          </p>
          <div className="quiz-actions">
            {activeSet && (
              <AppButton
                type="button"
                className="btn btn-primary"
                onClick={() => void handleStartSet(activeSet)}
                disabled={busyCreating}
              >
                {busyCreating ? '⏳ Đang tạo lượt mới…' : '🔁 Làm lượt mới bài này'}
              </AppButton>
            )}
            <AppButton
              type="button"
              className={activeSet ? 'btn' : 'btn btn-primary'}
              onClick={resetToSetup}
            >
              ← Về thư viện quiz
            </AppButton>
          </div>
        </div>
        {error && (
          <div className="auth-message error" role="alert">
            {error}
          </div>
        )}
        {renderQuestionBlocks(renderReviewQuestion)}
      </section>
    );
  }

  return (
    <section className="quiz-session-view">
      <LoadingOverlay
        show={busyCreating}
        label={
          startingInfo?.generatingAi
            ? `🤖 ${startingInfo.model} đang soạn câu hỏi${startingInfo.name ? ` cho “${startingInfo.name}”` : ''}…`
            : startingInfo?.name
              ? `Đang mở bài quiz “${startingInfo.name}”…`
              : 'Đang chuẩn bị bài làm…'
        }
      />
      <QuizLibraryView user={user} busyStarting={busyCreating} onStartSet={handleStartSet} />

      {error && (
        <div className="auth-message error" role="alert">
          {error}
        </div>
      )}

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
                <strong>{item.quizSetName || modeLabel(item.mode)}</strong>
                <span>
                  {item.quizSetName ? `${modeLabel(item.mode)} • ` : ''}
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
