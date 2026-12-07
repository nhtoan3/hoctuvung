import React, { useEffect, useMemo, useState } from 'react';
import { DialogueContent, DialogueTurn } from '../../types';
import { generatePinyin } from '../../utils/chineseHelpers';

interface DialogueEditorProps {
  value: DialogueContent;
  /** Lưu nội dung hội thoại (App sẽ persist qua upsertLesson). */
  onChange: (next: DialogueContent) => void;
  onPlayAudio: (text: string) => void;
}

function nextTurnId(turns: DialogueTurn[]): number {
  return turns.reduce((max, turn) => Math.max(max, turn.id), 0) + 1;
}

/** Tạo/sửa nội dung một bài khoá hội thoại. */
export const DialogueEditor: React.FC<DialogueEditorProps> = ({
  value,
  onChange,
  onPlayAudio,
}) => {
  // Bản nháp cục bộ: chỉ lưu lên server khi bấm "Lưu hội thoại".
  const [draft, setDraft] = useState<DialogueContent>(value);
  const [dirty, setDirty] = useState(false);
  const [savedAt, setSavedAt] = useState<number>(0);

  const valueKey = useMemo(() => JSON.stringify(value), [value]);
  useEffect(() => {
    setDraft(value);
    setDirty(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valueKey]);

  const turns = draft.turns || [];

  const apply = (next: DialogueContent) => {
    setDraft(next);
    setDirty(true);
  };

  const updateTurn = (id: number, patch: Partial<DialogueTurn>) => {
    apply({
      ...draft,
      turns: turns.map((turn) => (turn.id === id ? { ...turn, ...patch } : turn)),
    });
  };

  const addTurn = () => {
    const last = turns[turns.length - 1];
    const speaker = last?.speaker === 'A' ? 'B' : 'A';
    apply({
      ...draft,
      turns: [
        ...turns,
        { id: nextTurnId(turns), speaker, hanzi: '', pinyin: '', meaning: '' },
      ],
    });
  };

  const removeTurn = (id: number) => {
    apply({ ...draft, turns: turns.filter((turn) => turn.id !== id) });
  };

  const moveTurn = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= turns.length) return;
    const next = [...turns];
    [next[index], next[target]] = [next[target], next[index]];
    apply({ ...draft, turns: next });
  };

  const fillPinyin = (turn: DialogueTurn) => {
    const generated = generatePinyin(turn.hanzi);
    if (generated) updateTurn(turn.id, { pinyin: generated });
  };

  const handleSave = () => {
    const cleaned: DialogueContent = {
      ...draft,
      turns: turns
        .filter((turn) => turn.hanzi.trim() || turn.meaning.trim())
        .map((turn) => ({
          ...turn,
          speaker: turn.speaker.trim() || 'A',
          hanzi: turn.hanzi.trim(),
          pinyin: turn.pinyin.trim(),
          meaning: turn.meaning.trim(),
        })),
      questions: draft.questions || [],
    };
    onChange(cleaned);
    setDraft(cleaned);
    setDirty(false);
    setSavedAt(Date.now());
  };

  return (
    <section className="dialogue-editor">
      <div className="dialogue-editor-head">
        <div className="dialogue-editor-meta">
          <label className="dialogue-field">
            <span>Tiêu đề phụ</span>
            <input
              type="text"
              className="preview-input"
              value={draft.title || ''}
              placeholder="vd: Mua sắm ở chợ"
              onChange={(e) => apply({ ...draft, title: e.target.value })}
            />
          </label>
          <label className="dialogue-field">
            <span>Bối cảnh</span>
            <input
              type="text"
              className="preview-input"
              value={draft.scenario || ''}
              placeholder="vd: Hai người mua táo ở chợ"
              onChange={(e) => apply({ ...draft, scenario: e.target.value })}
            />
          </label>
          <label className="dialogue-field dialogue-field-narrow">
            <span>Trình độ</span>
            <input
              type="text"
              className="preview-input"
              value={draft.level || ''}
              placeholder="vd: HSK2"
              onChange={(e) => apply({ ...draft, level: e.target.value })}
            />
          </label>
        </div>
        <div className="dialogue-editor-actions">
          <button type="button" className="btn" onClick={addTurn}>
            ➕ Thêm lượt
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleSave}
            disabled={!dirty}
          >
            💾 Lưu hội thoại
          </button>
          {!dirty && savedAt > 0 && <span className="dialogue-saved-hint">Đã lưu</span>}
        </div>
      </div>

      {turns.length === 0 ? (
        <div className="empty-state-card" style={{ textAlign: 'center', padding: 32 }}>
          <p style={{ color: 'var(--text-muted)', marginBottom: 12 }}>
            Chưa có lượt nói nào. Bấm “Thêm lượt” để bắt đầu.
          </p>
          <button type="button" className="btn btn-primary" onClick={addTurn}>
            ➕ Thêm lượt đầu tiên
          </button>
        </div>
      ) : (
        <ol className="dialogue-edit-list">
          {turns.map((turn, index) => (
            <li key={turn.id} className="dialogue-edit-row">
              <div className="dialogue-edit-row-head">
                <span className="dialogue-edit-index">#{index + 1}</span>
                <input
                  type="text"
                  className="preview-input dialogue-speaker-input"
                  value={turn.speaker}
                  placeholder="A"
                  onChange={(e) => updateTurn(turn.id, { speaker: e.target.value })}
                  title="Nhãn người nói"
                />
                <div className="dialogue-edit-row-actions">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => onPlayAudio(turn.hanzi)}
                    disabled={!turn.hanzi}
                    title="Nghe lượt này"
                  >
                    🔊
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => moveTurn(index, -1)}
                    disabled={index === 0}
                    title="Lên"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => moveTurn(index, 1)}
                    disabled={index === turns.length - 1}
                    title="Xuống"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => removeTurn(turn.id)}
                    title="Xóa lượt"
                  >
                    🗑️
                  </button>
                </div>
              </div>
              <label className="dialogue-field">
                <span>Chữ Hán</span>
                <textarea
                  className="preview-input hanzi-font"
                  rows={2}
                  value={turn.hanzi}
                  placeholder="vd: 你好！苹果多少钱一斤？"
                  onChange={(e) => updateTurn(turn.id, { hanzi: e.target.value })}
                />
              </label>
              <div className="dialogue-field-row">
                <label className="dialogue-field">
                  <span>Pinyin</span>
                  <div className="dialogue-pinyin-input">
                    <input
                      type="text"
                      className="preview-input"
                      value={turn.pinyin}
                      placeholder="nǐ hǎo! píngguǒ duōshǎo qián yì jīn?"
                      onChange={(e) => updateTurn(turn.id, { pinyin: e.target.value })}
                    />
                    <button
                      type="button"
                      className="btn"
                      onClick={() => fillPinyin(turn)}
                      title="Tự sinh pinyin từ chữ Hán"
                      disabled={!turn.hanzi.trim()}
                    >
                      ✨ Pinyin
                    </button>
                  </div>
                </label>
                <label className="dialogue-field">
                  <span>Nghĩa tiếng Việt</span>
                  <input
                    type="text"
                    className="preview-input"
                    value={turn.meaning}
                    placeholder="vd: Xin chào! Táo bao nhiêu tiền một cân?"
                    onChange={(e) => updateTurn(turn.id, { meaning: e.target.value })}
                  />
                </label>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
};
