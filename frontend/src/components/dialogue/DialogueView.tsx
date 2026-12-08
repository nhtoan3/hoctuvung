import React, { useMemo, useState } from 'react';
import { DialogueContent } from '../../types';
import { AppButton } from '../../ui/AppButton';

interface DialogueViewProps {
  content: DialogueContent;
  /** Phát TTS cho một đoạn chữ Hán. */
  onPlayAudio: (text: string) => void;
}

/**
 * Hiển thị một bài khoá hội thoại: từng lượt nói kèm pinyin/nghĩa,
 * nút nghe riêng từng lượt và nghe cả bài.
 */
export const DialogueView: React.FC<DialogueViewProps> = ({ content, onPlayAudio }) => {
  const [hidePinyin, setHidePinyin] = useState(false);
  const [hideMeaning, setHideMeaning] = useState(false);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});

  const turns = content.turns || [];
  const fullText = useMemo(
    () =>
      turns
        .map((turn) => turn.hanzi.trim())
        .filter(Boolean)
        .join('。'),
    [turns]
  );

  const toggleReveal = (key: string) => {
    setRevealed((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  if (turns.length === 0) {
    return (
      <div className="empty-state-card" style={{ textAlign: 'center', padding: 40 }}>
        <h2 style={{ color: 'var(--primary)', marginBottom: 8 }}>Bài hội thoại chưa có nội dung</h2>
        <p style={{ color: 'var(--text-muted)' }}>
          {content.title
            ? 'Chủ bài chưa thêm lượt nói nào.'
            : 'Mở tab chỉnh sửa để thêm các lượt nói cho bài hội thoại.'}
        </p>
      </div>
    );
  }

  return (
    <section className="dialogue-view">
      {(content.scenario || content.level || content.title) && (
        <div className="dialogue-meta-card">
          {content.title && <h3>{content.title}</h3>}
          <div className="dialogue-meta-line">
            {content.level && <span className="dialogue-chip">🏷️ {content.level}</span>}
            {content.scenario && <span className="dialogue-scenario">{content.scenario}</span>}
          </div>
        </div>
      )}

      <div className="toolbar-card">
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
            disabled={!fullText}
            title="Nghe toàn bộ hội thoại"
          >
            🔊 Nghe cả bài
          </AppButton>
        </div>
      </div>

      <ol className="dialogue-turn-list">
        {turns.map((turn) => {
          const pinyinKey = `p-${turn.id}`;
          const meaningKey = `m-${turn.id}`;
          return (
            <li key={turn.id} className="dialogue-turn">
              <div className="dialogue-turn-head">
                <span className="dialogue-speaker">{turn.speaker || '?'}</span>
                <AppButton
                  type="button"
                  className="btn dialogue-play-btn"
                  onClick={() => onPlayAudio(turn.hanzi)}
                  title="Nghe lượt này"
                  disabled={!turn.hanzi}
                >
                  🔊
                </AppButton>
              </div>
              <div className="dialogue-turn-body">
                <div className="dialogue-hanzi hanzi-font">{turn.hanzi || '—'}</div>
                {turn.pinyin && (
                  <div
                    className={`dialogue-pinyin ${hidePinyin && !revealed[pinyinKey] ? 'masked' : ''}`}
                    onClick={() => hidePinyin && toggleReveal(pinyinKey)}
                  >
                    {turn.pinyin}
                  </div>
                )}
                {turn.meaning && (
                  <div
                    className={`dialogue-meaning ${hideMeaning && !revealed[meaningKey] ? 'masked' : ''}`}
                    onClick={() => hideMeaning && toggleReveal(meaningKey)}
                  >
                    {turn.meaning}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
};
