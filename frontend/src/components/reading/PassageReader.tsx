import React, { useEffect, useMemo, useState } from 'react';
import { AppButton } from '../../ui/AppButton';
import { ReadingPassage } from '../../types';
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
}) => {
  const [hidePinyin, setHidePinyin] = useState(false);
  const [hideMeaning, setHideMeaning] = useState(false);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});

  // Đổi đoạn văn: đặt lại chế độ ẩn/hiện.
  useEffect(() => {
    setHidePinyin(false);
    setHideMeaning(false);
    setRevealed({});
  }, [passage.id]);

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
              <p className="reading-title-meaning">{passage.titleMeaning}</p>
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
    </article>
  );
};
