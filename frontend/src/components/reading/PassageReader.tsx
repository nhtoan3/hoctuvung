import React, { useEffect, useMemo, useState } from 'react';
import { Alert } from '@mui/material';
import { AppButton } from '../../ui/AppButton';
import { AppTextField } from '../../ui/AppTextField';
import { ProgressRing } from '../ProgressRing';
import {
  ReadingGradeResult,
  ReadingPassage,
  ReadingPassageAttempt,
} from '../../types';
import {
  fetchReadingPassageAttempts,
  gradeReadingPassage,
} from '../../utils/apiClient';
import { generatePinyin } from '../../utils/chineseHelpers';

interface PassageReaderProps {
  passage: ReadingPassage;
  /** Phát TTS cho một câu tiếng Trung. */
  onPlayAudio: (text: string) => void;
  onClose?: () => void;
  /** Người xem có phải chủ đoạn văn không (hiện nút chia sẻ/xoá). */
  isOwn?: boolean;
  onShare?: (passage: ReadingPassage) => void;
  onDelete?: (passage: ReadingPassage) => void;
  /** Người xem có được gửi câu trả lời để AI chấm không (cần đăng nhập). */
  canGrade?: boolean;
  /** Mở hộp đăng nhập khi khách chưa đăng nhập mà bấm chấm bài. */
  onRequestLogin?: () => void;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Tô đậm các từ vựng nguồn xuất hiện trong câu (ưu tiên từ dài). */
function highlightWords(text: string, words: string[]): React.ReactNode {
  const terms = [...new Set(words.filter(Boolean))].sort((a, b) => b.length - a.length);
  if (terms.length === 0) return text;
  const regex = new RegExp(`(${terms.map(escapeRegExp).join('|')})`, 'g');
  return text.split(regex).map((part, index) =>
    terms.includes(part) ? (
      <mark className="reading-hl" key={index}>
        {part}
      </mark>
    ) : (
      <React.Fragment key={index}>{part}</React.Fragment>
    )
  );
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Đọc một đoạn văn luyện đọc: từng câu Hán + pinyin + nghĩa,
 * tô đậm từ khoá, ẩn/hiện pinyin & nghĩa (toàn đoạn + từng câu),
 * nghe từng câu qua TTS hiện có.
 */
export const PassageReader: React.FC<PassageReaderProps> = ({
  passage,
  onPlayAudio,
  onClose,
  isOwn = false,
  onShare,
  onDelete,
  canGrade = true,
  onRequestLogin,
}) => {
  // Mặc định ẩn pinyin và nghĩa để tự luyện; bấm từng dòng để hiện riêng.
  const [hidePinyin, setHidePinyin] = useState(true);
  const [hideMeaning, setHideMeaning] = useState(true);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});

  const questions = passage.questions || [];

  // Câu hỏi hiểu đoạn văn + AI chấm.
  const [answers, setAnswers] = useState<string[]>(() => questions.map(() => ''));
  const [gradeResult, setGradeResult] = useState<ReadingGradeResult | null>(null);
  const [grading, setGrading] = useState(false);
  const [gradeError, setGradeError] = useState('');
  const [attempts, setAttempts] = useState<ReadingPassageAttempt[]>([]);
  const [attemptsError, setAttemptsError] = useState('');

  // Đổi đoạn văn: đặt lại chế độ ẩn/hiện (mặc định ẩn) và phần làm bài.
  useEffect(() => {
    setHidePinyin(true);
    setHideMeaning(true);
    setRevealed({});
    setAnswers(questions.map(() => ''));
    setGradeResult(null);
    setGradeError('');
    setAttempts([]);
    setAttemptsError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passage.id]);

  // Điền lại câu trả lời + kết quả của lượt làm gần nhất (nếu có).
  useEffect(() => {
    if (!canGrade || questions.length === 0) return;
    let cancelled = false;
    fetchReadingPassageAttempts(passage.id)
      .then((list) => {
        if (cancelled) return;
        setAttempts(list);
        const latest = list[0];
        if (latest) {
          setAnswers(questions.map((_, index) => latest.answers[index] || ''));
          if (latest.detail) setGradeResult(latest.detail);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setAttemptsError(
          `${
            err instanceof Error ? err.message : 'Không tải được lịch sử làm bài.'
          } Nếu vừa cập nhật tính năng này, hãy chạy file supabase-reading-passages-questions.sql trong Supabase.`
        );
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passage.id, canGrade]);

  const fullText = useMemo(
    () =>
      (passage.sentences || [])
        .map((sentence) => sentence.hanzi.trim())
        .filter(Boolean)
        .join('。'),
    [passage.sentences]
  );
  // Giọng Neural chỉ xử lý câu ngắn; đoạn dài thì nghe từng câu.
  const canPlayAll = fullText.length > 0 && fullText.length <= 200;

  const toggleReveal = (key: string) => {
    setRevealed((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const setAnswer = (index: number, value: string) => {
    setAnswers((prev) => prev.map((item, itemIndex) => (itemIndex === index ? value : item)));
  };

  const handleGrade = async () => {
    if (grading || questions.length === 0) return;
    if (!canGrade) {
      onRequestLogin?.();
      return;
    }
    if (answers.every((answer) => answer.trim() === '')) {
      setGradeError('Hãy trả lời ít nhất một câu rồi bấm “Chấm bài”.');
      return;
    }
    setGrading(true);
    setGradeError('');
    try {
      const { result, attempt } = await gradeReadingPassage(passage.id, answers);
      setGradeResult(result);
      setAttempts((prev) => [attempt, ...prev]);
    } catch (err) {
      setGradeError(
        err instanceof Error ? err.message : 'Không chấm được bài lúc này. Thử lại sau.'
      );
    } finally {
      setGrading(false);
    }
  };

  const terms = (passage.sourceWords || []).map((word) => word.hanzi);
  const sourceNames = (passage.sourceRefs || [])
    .map((ref) => ref.lessonName?.trim())
    .filter(Boolean) as string[];
  const author = passage.authorName?.trim();

  return (
    <article className="reading-result passage-reader">
      <header className="reading-result-head">
        <div className="passage-reader-headline">
          <div className="passage-reader-titlewrap">
            <h4>{passage.title || 'Đoạn văn luyện đọc'}</h4>
            {passage.titleMeaning && (
              <p
                className={`reading-title-meaning ${
                  hideMeaning && !revealed['title'] ? 'masked reading-meaning' : ''
                }`}
                onClick={() =>
                  hideMeaning && !revealed['title'] && toggleReveal('title')
                }
                title={
                  hideMeaning && !revealed['title']
                    ? 'Bấm để hiện nghĩa tiêu đề'
                    : undefined
                }
              >
                {passage.titleMeaning}
              </p>
            )}
          </div>
          <div className="passage-reader-chips">
            {passage.isPublic ? (
              <span className="passage-chip is-public">🌐 Công khai</span>
            ) : !isOwn ? (
              <span className="passage-chip">👥 Được chia sẻ với bạn</span>
            ) : null}
            {onClose && (
              <AppButton
                className="btn passage-reader-close"
                onClick={onClose}
                title="Đóng đoạn văn"
                aria-label="Đóng đoạn văn"
              >
                ✕
              </AppButton>
            )}
          </div>
        </div>
        <p className="reading-result-meta">
          {passage.sentences.length} câu • {passage.sourceWords.length} từ vựng
          {author && !isOwn ? ` • 👤 ${author}` : ''}
          {passage.generatedByModel ? ` • 🤖 Sinh bằng ${passage.generatedByModel}` : ''}
          {passage.createdAt ? ` • ${formatDate(passage.createdAt)}` : ''}
        </p>
        {sourceNames.length > 0 && (
          <p className="passage-sources">
            Nguồn: {sourceNames.join(', ')}
          </p>
        )}
      </header>

      <div className="toolbar-card passage-reader-toolbar">
        <div className="toolbar-group">
          <AppButton
            className={`btn ${hidePinyin ? 'active' : ''}`}
            onClick={() => setHidePinyin((value) => !value)}
          >
            {hidePinyin ? 'Hiện Pinyin' : 'Ẩn Pinyin'}
          </AppButton>
          <AppButton
            className={`btn ${hideMeaning ? 'active' : ''}`}
            onClick={() => setHideMeaning((value) => !value)}
          >
            {hideMeaning ? 'Hiện Nghĩa' : 'Ẩn Nghĩa'}
          </AppButton>
        </div>
        <div className="toolbar-group">
          <AppButton
            className="btn btn-primary"
            onClick={() => onPlayAudio(fullText)}
            disabled={!canPlayAll}
            title={
              canPlayAll
                ? 'Nghe cả đoạn'
                : 'Đoạn văn dài — hãy nghe từng câu bằng nút 🔊'
            }
          >
            🔊 Nghe cả đoạn
          </AppButton>
          {isOwn && onShare && (
            <AppButton
              className="btn"
              onClick={() => onShare(passage)}
              title="Chia sẻ đoạn văn"
            >
              🔗 Chia sẻ
            </AppButton>
          )}
          {isOwn && onDelete && (
            <AppButton
              className="btn btn-danger"
              onClick={() => onDelete(passage)}
              title="Xoá đoạn văn"
            >
              🗑️ Xoá
            </AppButton>
          )}
        </div>
      </div>

      {(hidePinyin || hideMeaning) && (
        <p className="passage-reveal-hint">
          Đang ẩn — bấm vào dòng bị che để hiện lại từng câu khi tự luyện.
        </p>
      )}

      <ol className="reading-sentences">
        {passage.sentences.map((sentence, index) => {
          const pinyin = sentence.pinyin || generatePinyin(sentence.hanzi);
          const pinyinKey = `p-${index}`;
          const meaningKey = `m-${index}`;
          const pinyinMasked = hidePinyin && !revealed[pinyinKey];
          const meaningMasked = hideMeaning && !revealed[meaningKey];
          return (
            <li className="reading-sentence" key={`${passage.id}-${index}`}>
              <div className="reading-sentence-main">
                <p className="reading-hanzi">{highlightWords(sentence.hanzi, terms)}</p>
                {pinyin && (
                  <p
                    className={`reading-pinyin ${pinyinMasked ? 'masked' : ''}`}
                    onClick={() => pinyinMasked && toggleReveal(pinyinKey)}
                    title={pinyinMasked ? 'Bấm để hiện pinyin câu này' : undefined}
                  >
                    {pinyin}
                  </p>
                )}
                {sentence.meaning && (
                  <p
                    className={`reading-meaning ${meaningMasked ? 'masked' : ''}`}
                    onClick={() => meaningMasked && toggleReveal(meaningKey)}
                    title={meaningMasked ? 'Bấm để hiện nghĩa câu này' : undefined}
                  >
                    {sentence.meaning}
                  </p>
                )}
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
          );
        })}
      </ol>

      {questions.length > 0 && (
        <section className="passage-questions" aria-label="Câu hỏi kiểm tra hiểu đoạn văn">
          <h5>❓ Kiểm tra hiểu đoạn văn ({questions.length} câu)</h5>
          <p className="passage-questions-hint">
            Đọc đoạn văn rồi trả lời ngắn gọn bằng tiếng Trung (chữ Hán). Bấm “Chấm bài” để AI
            kiểm tra đúng/chưa đúng từng câu
            {attempts.length > 0
              ? ` • Đã làm ${attempts.length} lượt`
              : ''}
            .
          </p>

          {attemptsError && (
            <Alert severity="warning" sx={{ mb: 1 }}>
              {attemptsError}
            </Alert>
          )}
          {gradeError && (
            <Alert severity="error" onClose={() => setGradeError('')} sx={{ mb: 1 }}>
              {gradeError}
            </Alert>
          )}
          {gradeResult && (
            <Alert
              severity={gradeResult.percent >= 50 ? 'success' : 'warning'}
              sx={{ mb: 1 }}
            >
              Kết quả: {gradeResult.score}/{gradeResult.total} câu đúng ({gradeResult.percent}
              %)
              {gradeResult.model ? ` • AI chấm bằng ${gradeResult.model}` : ''}
            </Alert>
          )}

          <ol className="passage-question-list">
            {questions.map((question, index) => {
              const item = gradeResult?.results.find((r) => r.index === index);
              return (
                <li className="passage-question-item" key={index}>
                  <p className="passage-question-text hanzi-font">
                    Câu {index + 1}: {question.question}
                  </p>
                  <AppTextField
                    value={answers[index] || ''}
                    onChange={(event) => setAnswer(index, event.target.value)}
                    placeholder="Nhập câu trả lời bằng tiếng Trung…"
                    disabled={grading || !canGrade}
                    slotProps={{ input: { 'aria-label': `Câu trả lời câu ${index + 1}` } }}
                    fullWidth
                  />
                  {item && (
                    <p
                      className={`passage-question-feedback ${
                        item.correct ? 'is-correct' : 'is-wrong'
                      }`}
                    >
                      {item.correct ? '✅ Đúng' : '❌ Chưa đúng'}
                      {item.feedback ? ` — ${item.feedback}` : ''}
                      {!item.correct && item.correctAnswer
                        ? ` Đáp án đúng: ${item.correctAnswer}`
                        : ''}
                    </p>
                  )}
                </li>
              );
            })}
          </ol>

          <div className="passage-questions-actions">
            <AppButton
              className="btn btn-primary"
              onClick={handleGrade}
              disabled={grading || questions.length === 0}
            >
              {grading ? (
                <>
                  <ProgressRing size={16} label="Đang chấm bài" /> Đang chấm…
                </>
              ) : gradeResult ? (
                '📝 Chấm lại'
              ) : (
                '📝 Chấm bài'
              )}
            </AppButton>
            {!canGrade && (
              <span className="reading-hint">Đăng nhập để gửi câu trả lời cho AI chấm.</span>
            )}
          </div>
        </section>
      )}
    </article>
  );
};
