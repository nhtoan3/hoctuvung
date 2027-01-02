import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { VocabItem, VocabStatus } from '../types';
import { RadicalsDisplay } from './RadicalsDisplay';
import { AppButton } from '../ui/AppButton';

interface FlashcardViewProps {
  items: VocabItem[];
  onPlayAudio: (text: string) => void;
  onOpenStroke: (item: VocabItem) => void;
  onSetStatus: (id: number, status: VocabStatus) => void;
  /** Khách / bài public của người khác: không lưu tiến độ. */
  readOnly?: boolean;
}

const STATUS_LABELS = ['Chưa thuộc', 'Đang ôn', 'Đã thuộc'];

export const FlashcardView: React.FC<FlashcardViewProps> = ({
  items,
  onPlayAudio,
  onOpenStroke,
  onSetStatus,
  readOnly = false,
}) => {
  const [filter, setFilter] = useState<'all' | 'unlearned' | '0'>('all');
  const [deck, setDeck] = useState<VocabItem[]>(items);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [showFrontPinyin, setShowFrontPinyin] = useState(false);
  const [autoAudio, setAutoAudio] = useState(true);
  /** Chế độ mở rộng toàn màn hình (mobile / tablet). */
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const filtered = items.filter((item) => {
      if (filter === 'unlearned') return item.status === 0 || item.status === 1;
      if (filter === '0') return item.status === 0;
      return true;
    });
    setDeck(filtered);
    setIndex((prev) => (prev >= filtered.length ? Math.max(0, filtered.length - 1) : prev));
    setFlipped(false);
  }, [items, filter]);

  const currentItem = deck[index];

  const flipCard = useCallback(() => {
    if (!currentItem) return;
    setFlipped((prev) => {
      const next = !prev;
      if (next && autoAudio) {
        onPlayAudio(currentItem.hanzi);
      }
      return next;
    });
  }, [currentItem, autoAudio, onPlayAudio]);

  const nextCard = useCallback(() => {
    if (deck.length === 0) return;
    const nextIdx = (index + 1) % deck.length;
    setIndex(nextIdx);
    setFlipped(false);
    if (autoAudio && deck[nextIdx]) {
      onPlayAudio(deck[nextIdx].hanzi);
    }
  }, [deck, index, autoAudio, onPlayAudio]);

  const prevCard = useCallback(() => {
    if (deck.length === 0) return;
    const prevIdx = (index - 1 + deck.length) % deck.length;
    setIndex(prevIdx);
    setFlipped(false);
    if (autoAudio && deck[prevIdx]) {
      onPlayAudio(deck[prevIdx].hanzi);
    }
  }, [deck, index, autoAudio, onPlayAudio]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (document.querySelector('.MuiDialog-root:not(.MuiModal-hidden), .modal-backdrop.open')) return;

      if (e.code === 'Space') {
        e.preventDefault();
        flipCard();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        nextCard();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        prevCard();
      } else if (e.key.toLowerCase() === 'a' && currentItem) {
        e.preventDefault();
        onPlayAudio(currentItem.hanzi);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [flipCard, nextCard, prevCard, currentItem, onPlayAudio]);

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

  const handleShuffle = () => {
    const copy = [...deck];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    setDeck(copy);
    setIndex(0);
    setFlipped(false);
    if (autoAudio && copy[0]) {
      onPlayAudio(copy[0].hanzi);
    }
  };

  const deckContent = (
    <div className="fc-wrapper">
        <div className="toolbar-card">
          <div className="toolbar-group">
            <AppButton
              className={`btn ${filter === 'all' ? 'active' : ''}`}
              onClick={() => setFilter('all')}
            >
              Tất cả
            </AppButton>
            <AppButton
              className={`btn ${filter === 'unlearned' ? 'active' : ''}`}
              onClick={() => setFilter('unlearned')}
            >
              Chưa thuộc/Đang ôn
            </AppButton>
            <AppButton
              className={`btn ${filter === '0' ? 'active' : ''}`}
              onClick={() => setFilter('0')}
            >
              Chưa thuộc
            </AppButton>
          </div>
          <div className="toolbar-group">
            <AppButton
              className={`btn ${showFrontPinyin ? 'active' : ''}`}
              onClick={() => setShowFrontPinyin((v) => !v)}
            >
              {showFrontPinyin ? 'Ẩn Pinyin' : 'Hiện Pinyin'}
            </AppButton>
            <AppButton
              className={`btn ${autoAudio ? 'active' : ''}`}
              onClick={() => setAutoAudio((v) => !v)}
            >
              🔊 Tự đọc
            </AppButton>
            <AppButton className="btn" onClick={handleShuffle}>
              🔀 Xáo trộn
            </AppButton>
            {!expanded && (
              <AppButton
                className="btn fc-expand-btn"
                onClick={() => setExpanded(true)}
                title="Mở rộng toàn màn hình"
              >
                ⛶ Mở rộng
              </AppButton>
            )}
          </div>
        </div>

        {!currentItem ? (
          <div className="quiz-card" style={{ textAlign: 'center', padding: 36 }}>
            <p style={{ fontSize: '1.05rem', fontWeight: 600, marginBottom: 10 }}>
              Không có thẻ nào trong nhóm lọc này!
            </p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
              <AppButton className="btn btn-primary" onClick={() => setFilter('all')}>
                Xem tất cả
              </AppButton>
              {expanded && (
                <AppButton
                  className="btn fc-collapse-btn"
                  onClick={() => setExpanded(false)}
                  title="Thoát toàn màn hình"
                >
                  ⤡ Thu nhỏ
                </AppButton>
              )}
            </div>
          </div>
        ) : (
          <div className="fc-body">
            <div className="fc-meta">
              <span>
                Thẻ {index + 1} / {deck.length}
              </span>
              <span className="fc-meta-hint">
                Nhấn <strong>Space</strong> để lật • <strong>← / →</strong> chuyển thẻ •{' '}
                <strong>A</strong> nghe lại
              </span>
              {expanded && (
                <AppButton
                  className="btn fc-collapse-btn"
                  onClick={() => setExpanded(false)}
                  title="Thoát toàn màn hình"
                >
                  ⤡ Thu nhỏ
                </AppButton>
              )}
            </div>

            <div className="fc-scene">
              <div className={`fc-card ${flipped ? 'is-flipped' : ''}`} onClick={flipCard}>
                <div className="fc-face fc-front">
                  <div className="fc-face-top">
                    <span className="fc-index-badge">#{index + 1}</span>
                    <span className={`status-pill status-${currentItem.status}`}>
                      {STATUS_LABELS[currentItem.status]}
                    </span>
                  </div>
                  <div className="fc-center">
                    <div className="fc-hanzi-large hanzi-font">{currentItem.hanzi}</div>
                    {showFrontPinyin && (
                      <div className="fc-front-pinyin">{currentItem.pinyin}</div>
                    )}
                    <button
                      className="audio-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        onPlayAudio(currentItem.hanzi);
                      }}
                    >
                      🔊 Nghe
                    </button>
                  </div>
                  <div className="fc-face-bottom">Bấm vào thẻ để xem Pinyin, Nghĩa & Bộ thủ</div>
                </div>

                <div className="fc-face fc-back">
                  <div className="fc-face-top">
                    <span className="fc-index-badge">#{index + 1}</span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        className="write-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenStroke(currentItem);
                        }}
                      >
                        ✏️ Viết
                      </button>
                      <button
                        className="audio-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPlayAudio(currentItem.hanzi);
                        }}
                      >
                        🔊 Nghe lại
                      </button>
                    </div>
                  </div>
                  <div className="fc-center">
                    <div className="fc-back-hanzi hanzi-font">{currentItem.hanzi}</div>
                    <div className="fc-back-pinyin">{currentItem.pinyin}</div>
                    <div className="fc-back-meaning">{currentItem.meaning}</div>
                    <div className="fc-back-radicals">
                      <RadicalsDisplay radicals={currentItem.radicals} />
                    </div>
                  </div>
                  <div className="fc-face-bottom">Bấm vào thẻ để quay lại mặt trước</div>
                </div>
              </div>
            </div>

            <div className="fc-nav-row">
              <AppButton className="btn" onClick={prevCard}>
                ← Thẻ trước
              </AppButton>
              <AppButton className="btn btn-primary" onClick={flipCard}>
                🔄 Lật thẻ
              </AppButton>
              <AppButton className="btn" onClick={nextCard}>
                Thẻ tiếp →
              </AppButton>
            </div>

            {!readOnly && (
              <div className="fc-rate-box">
                <span className="fc-rate-label">Đánh dấu mức độ nhớ:</span>
                <div className="fc-rate-btns">
                  {([0, 1, 2] as const).map((rate) => (
                    <button
                      key={rate}
                      className={`rate-btn r-${rate} ${currentItem.status === rate ? 'current' : ''}`}
                      onClick={() => onSetStatus(currentItem.id, rate)}
                    >
                      {STATUS_LABELS[rate]}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
    </div>
  );

  if (!expanded) return <section>{deckContent}</section>;

  return (
    <section>
      {createPortal(
        <div
          className="fc-fullscreen"
          role="dialog"
          aria-modal="true"
          aria-label="Flashcard toàn màn hình"
        >
          {deckContent}
        </div>,
        document.body
      )}
    </section>
  );
};
