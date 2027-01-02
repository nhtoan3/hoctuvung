import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { QuizMode, VocabItem, VocabStatus } from '../types';
import { ConfirmModal } from './ConfirmModal';
import { AppButton } from '../ui/AppButton';

interface QuizViewProps {
  items: VocabItem[];
  onPlayAudio: (text: string, overrideRate?: number) => void;
  onOpenStroke: (item: VocabItem) => void;
  onSetStatus: (id: number, status: VocabStatus) => void;
  /** Khách / bài public của người khác: không lưu tiến độ. */
  readOnly?: boolean;
  /** Banner ngữ cảnh (ví dụ thông tin trộn nhiều bài) để giữ khi mở rộng toàn màn hình. */
  contextBanner?: React.ReactNode;
}

interface QuizQuestion {
  item: VocabItem;
  qType: Exclude<QuizMode, 'mix'>;
  options: VocabItem[];
}

const MODE_NAMES: Record<Exclude<QuizMode, 'mix'>, string> = {
  'hanzi-to-meaning': 'Chữ Hán → Chọn nghĩa',
  'audio-to-hanzi': 'Phát âm → Chọn chữ Hán',
  'meaning-to-hanzi': 'Nghĩa → Chọn chữ Hán',
};

function normalizeMeaningKey(str: string): string {
  return str.replace(/\([^)]*\)/g, '').trim().toLowerCase();
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildOptions(correctItem: VocabItem, qType: Exclude<QuizMode, 'mix'>, allItems: VocabItem[]): VocabItem[] {
  const isMeaningOption = qType === 'hanzi-to-meaning';
  const correctKey = isMeaningOption ? normalizeMeaningKey(correctItem.meaning) : correctItem.hanzi;

  const candidates = allItems.filter((cand) => {
    if (cand.id === correctItem.id) return false;
    const candKey = isMeaningOption ? normalizeMeaningKey(cand.meaning) : cand.hanzi;
    return candKey !== correctKey;
  });

  const distractors: VocabItem[] = [];
  const seenValues = new Set([correctKey]);

  for (const cand of shuffleArray(candidates)) {
    const val = isMeaningOption ? normalizeMeaningKey(cand.meaning) : cand.hanzi;
    if (!seenValues.has(val)) {
      seenValues.add(val);
      distractors.push(cand);
      if (distractors.length === 3) break;
    }
  }

  return shuffleArray([correctItem, ...distractors]);
}

export const QuizView: React.FC<QuizViewProps> = ({
  items,
  onPlayAudio,
  onOpenStroke,
  onSetStatus,
  readOnly = false,
  contextBanner,
}) => {
  const [quizMode, setQuizMode] = useState<QuizMode>('hanzi-to-meaning');
  const [onlyUnlearned, setOnlyUnlearned] = useState(false);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [wrongItems, setWrongItems] = useState<VocabItem[]>([]);
  const [selectedOptId, setSelectedOptId] = useState<number | null>(null);
  const [showSummary, setShowSummary] = useState(false);
  const [markedReview, setMarkedReview] = useState(false);
  const [notice, setNotice] = useState('');
  const [expanded, setExpanded] = useState(false);

  const startQuiz = useCallback(
    (mode: QuizMode = quizMode, unlearned: boolean = onlyUnlearned, customPool?: VocabItem[]) => {
      if (items.length === 0) {
        setQuestions([]);
        return;
      }

      let pool = customPool;
      let nextUnlearned = unlearned;

      if (!pool) {
        pool = items.filter((item) => (!unlearned ? true : item.status === 0 || item.status === 1));
        if (pool.length === 0) {
          pool = [...items];
          nextUnlearned = false;
          setOnlyUnlearned(false);
        }
      }

      const subModes: Array<Exclude<QuizMode, 'mix'>> = [
        'hanzi-to-meaning',
        'audio-to-hanzi',
        'meaning-to-hanzi',
      ];
      const built = shuffleArray(pool).map((item, idx) => {
        const qType = mode === 'mix' ? subModes[idx % subModes.length] : mode;
        return {
          item,
          qType,
          options: buildOptions(item, qType, items),
        };
      });

      setQuestions(built);
      setCurrentIdx(0);
      setScore(0);
      setWrongItems([]);
      setSelectedOptId(null);
      setShowSummary(false);
      setMarkedReview(false);

      if (built[0]?.qType === 'audio-to-hanzi') {
        setTimeout(() => onPlayAudio(built[0].item.hanzi), 150);
      }
      return nextUnlearned;
    },
    [items, quizMode, onlyUnlearned, onPlayAudio]
  );

  useEffect(() => {
    startQuiz(quizMode, onlyUnlearned);
  }, [items.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const currentQ = questions[currentIdx];
  const answered = selectedOptId !== null;
  const isCorrect = currentQ ? selectedOptId === currentQ.item.id : false;
  const isLast = currentIdx === questions.length - 1;

  const handleAnswer = useCallback(
    (optId: number) => {
      if (!currentQ || answered) return;
      setSelectedOptId(optId);
      if (optId === currentQ.item.id) {
        setScore((s) => s + 1);
      } else {
        setWrongItems((w) => [...w, currentQ.item]);
      }
      if (currentQ.qType !== 'audio-to-hanzi') {
        onPlayAudio(currentQ.item.hanzi);
      }
    },
    [currentQ, answered, onPlayAudio]
  );

  const handleNext = useCallback(() => {
    if (isLast) {
      setShowSummary(true);
    } else {
      const nextIdx = currentIdx + 1;
      setCurrentIdx(nextIdx);
      setSelectedOptId(null);
      if (questions[nextIdx]?.qType === 'audio-to-hanzi') {
        setTimeout(() => onPlayAudio(questions[nextIdx].item.hanzi), 150);
      }
    }
  }, [isLast, currentIdx, questions, onPlayAudio]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (document.querySelector('.MuiDialog-root:not(.MuiModal-hidden), .modal-backdrop.open')) return;
      if (showSummary || !currentQ) return;

      if (!answered && ['1', '2', '3', '4'].includes(e.key)) {
        const opt = currentQ.options[Number(e.key) - 1];
        if (opt) handleAnswer(opt.id);
      } else if (answered && (e.key === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        handleNext();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [showSummary, currentQ, answered, handleAnswer, handleNext]);

  // Khoá cuộn nền khi đang mở rộng toàn màn hình.
  useEffect(() => {
    if (!expanded) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [expanded]);

  // Esc để thoát chế độ mở rộng (ưu tiên đóng modal con nếu đang mở).
  useEffect(() => {
    if (!expanded) return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('.MuiDialog-root:not(.MuiModal-hidden), .modal-backdrop.open')) return;
      setExpanded(false);
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [expanded]);

  if (items.length < 2) {
    return (
      <section className="quiz-wrapper">
        {contextBanner}
        <div className="quiz-card" style={{ textAlign: 'center', padding: 36 }}>
          <p style={{ fontWeight: 600, color: 'var(--text-muted)' }}>
            Cần ít nhất 2 từ vựng trong bài để bắt đầu kiểm tra trắc nghiệm.
          </p>
        </div>
      </section>
    );
  }

  const unlearnedCount = items.filter((i) => i.status !== 2).length;

  const quizContent = (
    <>
      {contextBanner}
      <div className="quiz-wrapper">
        <div className="toolbar-card">
          <div className="toolbar-group">
            {(
              [
                ['hanzi-to-meaning', '1. Chữ Hán → Chọn nghĩa'],
                ['audio-to-hanzi', '2. Phát âm → Chọn chữ Hán'],
                ['meaning-to-hanzi', '3. Nghĩa → Chọn chữ Hán'],
                ['mix', 'Trộn 3 dạng'],
              ] as const
            ).map(([mode, label]) => (
              <AppButton
                key={mode}
                className={`btn ${quizMode === mode ? 'active' : ''}`}
                onClick={() => {
                  setQuizMode(mode);
                  startQuiz(mode, onlyUnlearned);
                }}
              >
                {label}
              </AppButton>
            ))}
          </div>
          <div className="toolbar-group">
            <AppButton
              className={`btn ${onlyUnlearned ? 'active' : ''}`}
              onClick={() => {
                if (!onlyUnlearned && unlearnedCount === 0) {
                  setNotice(`Bạn đã đánh dấu thuộc tất cả ${items.length} từ.`);
                  return;
                }
                const next = !onlyUnlearned;
                setOnlyUnlearned(next);
                startQuiz(quizMode, next);
              }}
            >
              {onlyUnlearned
                ? `Phạm vi: Chưa thuộc/Đang ôn (${unlearnedCount})`
                : `Phạm vi: Tất cả (${items.length})`}
            </AppButton>
            <AppButton
              className="btn btn-primary"
              onClick={() => startQuiz(quizMode, onlyUnlearned)}
            >
              🔄 Làm lại
            </AppButton>
            {!expanded && (
              <AppButton
                className="btn quiz-expand-btn"
                onClick={() => setExpanded(true)}
                title="Mở rộng toàn màn hình"
              >
                ⛶ Mở rộng
              </AppButton>
            )}
          </div>
        </div>

        <div className="quiz-card">
          {!showSummary && currentQ ? (
            <div>
              <div className="quiz-header">
                <span className="quiz-mode-badge">{MODE_NAMES[currentQ.qType]}</span>
                <span className="quiz-score-badge">
                  Câu {currentIdx + 1} / {questions.length} • Đúng: {score}
                </span>
              </div>

              <div className="quiz-prompt-box">
                {currentQ.qType === 'hanzi-to-meaning' && (
                  <>
                    <div className="quiz-instruction">
                      Chọn nghĩa tiếng Việt đúng của chữ Hán sau:
                    </div>
                    <div className="quiz-hanzi-prompt hanzi-font">{currentQ.item.hanzi}</div>
                    <button
                      className="audio-btn"
                      onClick={() => onPlayAudio(currentQ.item.hanzi)}
                    >
                      🔊 Nghe
                    </button>
                  </>
                )}

                {currentQ.qType === 'audio-to-hanzi' && (
                  <>
                    <div className="quiz-instruction">
                      Nghe phát âm và chọn chữ Hán tương ứng:
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        gap: 10,
                        flexWrap: 'wrap',
                        justifyContent: 'center',
                        margin: '6px 0',
                      }}
                    >
                      <button
                        className="quiz-big-audio-btn"
                        onClick={() => onPlayAudio(currentQ.item.hanzi)}
                      >
                        🔊 Nghe
                      </button>
                      <AppButton
                        className="btn"
                        style={{ borderRadius: 99, padding: '10px 16px' }}
                        onClick={() => onPlayAudio(currentQ.item.hanzi, 0.7)}
                      >
                        🐢 Chậm
                      </AppButton>
                    </div>
                  </>
                )}

                {currentQ.qType === 'meaning-to-hanzi' && (
                  <>
                    <div className="quiz-instruction">Chọn chữ Hán có nghĩa tiếng Việt sau:</div>
                    <div className="quiz-meaning-prompt">{currentQ.item.meaning}</div>
                  </>
                )}
              </div>

              <div className="quiz-options-grid">
                {currentQ.options.map((optItem, idx) => {
                  const keys = ['A', 'B', 'C', 'D'];
                  const isHanziChoice = currentQ.qType !== 'hanzi-to-meaning';
                  let cls = 'quiz-opt-btn';
                  if (answered) {
                    if (optItem.id === currentQ.item.id) cls += ' correct';
                    else if (optItem.id === selectedOptId) cls += ' wrong';
                  }

                  return (
                    <button
                      key={optItem.id}
                      className={cls}
                      disabled={answered}
                      onClick={() => handleAnswer(optItem.id)}
                    >
                      <span className="quiz-opt-key">{keys[idx]}</span>
                      <span className={`quiz-opt-text ${isHanziChoice ? 'is-hanzi' : ''}`}>
                        {isHanziChoice ? optItem.hanzi : optItem.meaning}
                      </span>
                    </button>
                  );
                })}
              </div>

              {answered && (
                <div className={`quiz-feedback ${isCorrect ? 'fb-correct' : 'fb-wrong'}`}>
                  <div className="fb-details">
                    <strong>{isCorrect ? '✅ Chính xác!' : '❌ Chưa đúng!'}</strong>
                    &nbsp;{' '}
                    <span className="hanzi-font" style={{ fontSize: '1.25rem', fontWeight: 700 }}>
                      {currentQ.item.hanzi}
                    </span>{' '}
                    <em>({currentQ.item.pinyin})</em> — <strong>{currentQ.item.meaning}</strong>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="write-btn" onClick={() => onOpenStroke(currentQ.item)}>
                      ✏️ Viết
                    </button>
                    <button
                      className="audio-btn"
                      onClick={() => onPlayAudio(currentQ.item.hanzi)}
                    >
                      🔊 Nghe
                    </button>
                    <AppButton className="btn btn-primary" onClick={handleNext}>
                      {isLast ? 'Kết quả →' : 'Tiếp →'}
                    </AppButton>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="quiz-result-box">
              <div className="result-score-circle">
                <div className="result-score-num">
                  {score}/{questions.length}
                </div>
                <div className="result-score-pct">
                  {questions.length ? Math.round((score / questions.length) * 100) : 0}%
                </div>
              </div>
              <h2 style={{ fontSize: '1.25rem', color: 'var(--primary)', marginBottom: 4 }}>
                Hoàn thành bài kiểm tra!
              </h2>
              <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)' }}>
                Chế độ: {quizMode === 'mix' ? 'Trộn 3 dạng' : MODE_NAMES[quizMode]}
              </p>

              {wrongItems.length > 0 ? (
                <div className="wrong-list">
                  <div className="wrong-list-header">
                    Các từ cần ôn lại ({wrongItems.length} từ):
                  </div>
                  {wrongItems.map((item, idx) => (
                    <div key={`${item.id}-${idx}`} className="wrong-item">
                      <div>
                        <strong className="hanzi-font" style={{ fontSize: '1.3rem' }}>
                          {item.hanzi}
                        </strong>
                        <span style={{ color: '#566573', fontStyle: 'italic', margin: '0 6px' }}>
                          {item.pinyin}
                        </span>
                        <span>— {item.meaning}</span>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button className="write-btn" onClick={() => onOpenStroke(item)}>
                          ✏️ Viết
                        </button>
                        <button className="audio-btn" onClick={() => onPlayAudio(item.hanzi)}>
                          🔊 Nghe
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p style={{ color: 'var(--green-text)', fontWeight: 700, margin: '14px 0' }}>
                  Xuất sắc! Bạn trả lời đúng toàn bộ {questions.length} câu.
                </p>
              )}

              <div className="result-actions">
                <AppButton
                  className="btn btn-primary"
                  onClick={() => startQuiz(quizMode, onlyUnlearned)}
                >
                  🔁 Làm lại
                </AppButton>
                {wrongItems.length > 0 && (
                  <>
                    <AppButton
                      className="btn"
                      onClick={() => startQuiz(quizMode, onlyUnlearned, [...wrongItems])}
                    >
                      🎯 Ôn {wrongItems.length} câu sai
                    </AppButton>
                    {!readOnly && (
                      <AppButton
                        className="btn"
                        disabled={markedReview}
                        onClick={() => {
                          wrongItems.forEach((item) => {
                            if (item.status === 2 || item.status === 0) {
                              onSetStatus(item.id, 1);
                            }
                          });
                          setMarkedReview(true);
                        }}
                      >
                        {markedReview
                          ? '✅ Đã cập nhật trạng thái'
                          : '📌 Đánh dấu câu sai là "Đang ôn"'}
                      </AppButton>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="hint-bar">
          <span>
            Phím tắt khi làm bài: Nhấn phím <strong>1, 2, 3, 4</strong> để chọn đáp án • Nhấn{' '}
            <strong>Enter</strong> để sang câu tiếp.
          </span>
        </div>
      </div>
    </>
  );

  return (
    <section>
      {expanded
        ? createPortal(
            <div
              className="quiz-fullscreen"
              role="dialog"
              aria-modal="true"
              aria-label="Trắc nghiệm toàn màn hình"
            >
              <div className="quiz-fullscreen-inner">
                <div className="quiz-fullscreen-bar">
                  <span className="quiz-fullscreen-title">
                    {showSummary
                      ? '🎯 Kết quả trắc nghiệm'
                      : currentQ
                        ? `🎯 ${MODE_NAMES[currentQ.qType]} — Câu ${currentIdx + 1}/${questions.length}`
                        : '🎯 Trắc nghiệm'}
                  </span>
                  <AppButton
                    className="btn quiz-collapse-btn"
                    onClick={() => setExpanded(false)}
                    title="Thoát toàn màn hình"
                  >
                    ⤡ Thu nhỏ
                  </AppButton>
                </div>
                {quizContent}
              </div>
            </div>,
            document.body
          )
        : quizContent}

      <ConfirmModal
        isOpen={notice !== ''}
        title="Không còn từ chưa thuộc"
        message={notice}
        confirmLabel="Đã hiểu"
        cancelLabel={null}
        onConfirm={() => setNotice('')}
        onCancel={() => setNotice('')}
      />
    </section>
  );
};
