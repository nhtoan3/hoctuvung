import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DialogueContent, DialogueTurn } from '../../types';
import { generatePinyin } from '../../utils/chineseHelpers';
import { translateDialogueLines } from '../../utils/apiClient';
import { AppButton } from '../../ui/AppButton';
import { AppTextField } from '../../ui/AppTextField';

interface DialogueEditorProps {
  value: DialogueContent;
  /** Lưu nội dung hội thoại (App sẽ persist qua upsertLesson). */
  onChange: (next: DialogueContent) => void;
  onPlayAudio: (text: string) => void;
  /** Báo trạng thái chưa lưu cho cha (dirty-guard khi đóng modal). */
  onDirtyChange?: (dirty: boolean) => void;
}

function nextTurnId(turns: DialogueTurn[]): number {
  return turns.reduce((max, turn) => Math.max(max, turn.id), 0) + 1;
}

interface ParsedLine {
  speaker: string;
  hanzi: string;
}

/**
 * Tách đoạn văn bản dán vào thành các lượt nói.
 * Mỗi dòng dạng `Tên nhân vật: câu tiếng Trung`; dòng không có dấu hai chấm
 * được nối vào lượt ngay trước (hoặc thành lượt mới với nhãn A).
 */
function parseBulkText(text: string): ParsedLine[] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const result: ParsedLine[] = [];
  for (const line of lines) {
    const match = line.match(/^([^:：]{1,40})[:：]\s*(.+)$/);
    if (match) {
      result.push({ speaker: match[1].trim(), hanzi: match[2].trim() });
    } else if (result.length > 0) {
      const last = result[result.length - 1];
      last.hanzi = `${last.hanzi} ${line}`.trim();
    } else {
      result.push({ speaker: 'A', hanzi: line });
    }
  }
  return result.filter((row) => row.hanzi);
}

/** Tạo/sửa nội dung một bài khoá hội thoại. */
export const DialogueEditor: React.FC<DialogueEditorProps> = ({
  value,
  onChange,
  onPlayAudio,
  onDirtyChange,
}) => {
  // Bản nháp cục bộ: chỉ lưu lên server khi bấm "Lưu hội thoại".
  const [draft, setDraft] = useState<DialogueContent>(value);
  const [dirty, setDirty] = useState(false);
  const [savedAt, setSavedAt] = useState<number>(0);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMessage, setBulkMessage] = useState('');
  const [bulkError, setBulkError] = useState('');
  const [bulkReplace, setBulkReplace] = useState(false);

  const valueKey = useMemo(() => JSON.stringify(value), [value]);
  useEffect(() => {
    setDraft(value);
    setDirty(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valueKey]);

  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;
  useEffect(() => {
    onDirtyChangeRef.current?.(dirty);
  }, [dirty]);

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

  /**
   * Nhập cả đoạn hội thoại: tách lượt, tự sinh pinyin và dịch nghĩa qua
   * backend (Gemini nếu có key, không thì Google Translate).
   */
  const handleBulkAnalyze = async () => {
    const parsed = parseBulkText(bulkText);
    if (parsed.length === 0) {
      setBulkError('Chưa có dòng nào hợp lệ. Mỗi dòng nên có dạng “Nhân vật: câu tiếng Trung”.');
      return;
    }
    setBulkBusy(true);
    setBulkError('');
    setBulkMessage('');

    let meanings: string[] = [];
    let translateFailed = false;
    try {
      meanings = await translateDialogueLines(parsed.map((row) => row.hanzi));
    } catch (err) {
      translateFailed = true;
      setBulkError(
        err instanceof Error
          ? `${err.message} Pinyin vẫn được điền, bạn có thể tự nhập nghĩa.`
          : 'Không dịch được nghĩa. Pinyin vẫn được điền, bạn có thể tự nhập nghĩa.'
      );
    }

    const baseTurns = bulkReplace ? [] : turns;
    const startId = nextTurnId(baseTurns);
    const newTurns: DialogueTurn[] = parsed.map((row, index) => ({
      id: startId + index,
      speaker: row.speaker || 'A',
      hanzi: row.hanzi,
      pinyin: generatePinyin(row.hanzi),
      meaning: meanings[index] || '',
    }));

    apply({ ...draft, turns: [...baseTurns, ...newTurns] });
    setBulkText('');
    if (!translateFailed) {
      setBulkMessage(`Đã thêm ${newTurns.length} lượt kèm pinyin và nghĩa. Bấm “Lưu hội thoại” để lưu.`);
    }
    setBulkBusy(false);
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
            <AppTextField
              type="text"
              fullWidth
              value={draft.title || ''}
              placeholder="vd: Mua sắm ở chợ"
              onChange={(e) => apply({ ...draft, title: e.target.value })}
            />
          </label>
          <label className="dialogue-field">
            <span>Bối cảnh</span>
            <AppTextField
              type="text"
              fullWidth
              value={draft.scenario || ''}
              placeholder="vd: Hai người mua táo ở chợ"
              onChange={(e) => apply({ ...draft, scenario: e.target.value })}
            />
          </label>
          <label className="dialogue-field dialogue-field-narrow">
            <span>Trình độ</span>
            <AppTextField
              type="text"
              fullWidth
              value={draft.level || ''}
              placeholder="vd: HSK2"
              onChange={(e) => apply({ ...draft, level: e.target.value })}
            />
          </label>
        </div>
        <div className="dialogue-editor-actions">
          <AppButton
            type="button"
            className={`btn ${bulkOpen ? 'active' : ''}`}
            onClick={() => {
              setBulkOpen((open) => !open);
              setBulkError('');
              setBulkMessage('');
            }}
          >
            📥 Nhập nhanh
          </AppButton>
          <AppButton type="button" className="btn" onClick={addTurn}>
            ➕ Thêm lượt
          </AppButton>
          <AppButton
            type="button"
            className="btn btn-primary"
            onClick={handleSave}
            disabled={!dirty}
          >
            💾 Lưu hội thoại
          </AppButton>
          {!dirty && savedAt > 0 && <span className="dialogue-saved-hint">Đã lưu</span>}
        </div>
      </div>

      {bulkOpen && (
        <div className="dialogue-bulk-card">
          <div className="dialogue-bulk-head">
            <h3>📥 Nhập hội thoại</h3>
            <span className="dialogue-bulk-badge">Tự sinh pinyin + nghĩa</span>
          </div>
          <p className="dialogue-bulk-hint">
            Mỗi dòng theo dạng <code>Tên nhân vật: câu tiếng Trung</code>. Dòng không có dấu hai
            chấm sẽ được nối vào lượt ngay trước.
          </p>
          <AppTextField
            fullWidth
            multiline
            minRows={7}
            value={bulkText}
            placeholder={'A: 你好吗？\nB: 我很好，谢谢！'}
            slotProps={{ htmlInput: { className: 'hanzi-font' } }}
            sx={{ '& .MuiOutlinedInput-input': { fontSize: '0.95rem', lineHeight: 1.6 } }}
            onChange={(e) => {
              setBulkText(e.target.value);
              if (bulkError) setBulkError('');
              if (bulkMessage) setBulkMessage('');
            }}
          />
          <div className="dialogue-bulk-actions">
            <AppButton
              type="button"
              className="btn btn-primary"
              onClick={handleBulkAnalyze}
              disabled={bulkBusy || !bulkText.trim()}
            >
              {bulkBusy ? 'Đang xử lý…' : '✨ Phân tích'}
            </AppButton>
            <label className="dialogue-bulk-replace">
              <input
                type="checkbox"
                checked={bulkReplace}
                onChange={(e) => setBulkReplace(e.target.checked)}
                disabled={bulkBusy}
              />
              Thay thế các lượt hiện có
            </label>
            <AppButton
              type="button"
              className="btn"
              onClick={() => {
                setBulkText('');
                setBulkError('');
                setBulkMessage('');
              }}
              disabled={bulkBusy || !bulkText}
            >
              Xoá
            </AppButton>
          </div>
          {bulkError && <div className="auth-message error">{bulkError}</div>}
          {bulkMessage && <div className="auth-message info">{bulkMessage}</div>}
        </div>
      )}

      {turns.length === 0 ? (
        <div className="empty-state-card" style={{ textAlign: 'center', padding: 32 }}>
          <p style={{ color: 'var(--text-muted)', marginBottom: 12 }}>
            Chưa có lượt nói nào. Bấm “Thêm lượt” hoặc “Nhập nhanh” để bắt đầu.
          </p>
          <AppButton type="button" className="btn btn-primary" onClick={addTurn}>
            ➕ Thêm lượt
          </AppButton>
        </div>
      ) : (
        <ol className="dialogue-edit-list">
          {turns.map((turn, index) => (
            <li key={turn.id} className="dialogue-edit-row">
              <div className="dialogue-edit-row-head">
                <span className="dialogue-edit-index">#{index + 1}</span>
                <AppTextField
                  type="text"
                  value={turn.speaker}
                  placeholder="A"
                  onChange={(e) => updateTurn(turn.id, { speaker: e.target.value })}
                  title="Nhãn người nói"
                  sx={{
                    width: 80,
                    '& .MuiOutlinedInput-input': { padding: '6px 8px', textAlign: 'center' },
                  }}
                />
                <div className="dialogue-edit-row-actions">
                  <AppButton
                    type="button"
                    className="btn"
                    onClick={() => onPlayAudio(turn.hanzi)}
                    disabled={!turn.hanzi}
                    title="Nghe lượt này"
                  >
                    🔊
                  </AppButton>
                  <AppButton
                    type="button"
                    className="btn"
                    onClick={() => moveTurn(index, -1)}
                    disabled={index === 0}
                    title="Lên"
                  >
                    ↑
                  </AppButton>
                  <AppButton
                    type="button"
                    className="btn"
                    onClick={() => moveTurn(index, 1)}
                    disabled={index === turns.length - 1}
                    title="Xuống"
                  >
                    ↓
                  </AppButton>
                  <AppButton
                    type="button"
                    className="btn btn-danger"
                    onClick={() => removeTurn(turn.id)}
                    title="Xóa lượt"
                  >
                    🗑️
                  </AppButton>
                </div>
              </div>
              <label className="dialogue-field">
                <span>Chữ Hán</span>
                <AppTextField
                  fullWidth
                  multiline
                  minRows={2}
                  value={turn.hanzi}
                  placeholder="vd: 你好！苹果多少钱一斤？"
                  slotProps={{ htmlInput: { className: 'hanzi-font' } }}
                  onChange={(e) => updateTurn(turn.id, { hanzi: e.target.value })}
                />
              </label>
              <div className="dialogue-field-row">
                <label className="dialogue-field">
                  <span>Pinyin</span>
                  <div className="dialogue-pinyin-input">
                    <AppTextField
                      type="text"
                      value={turn.pinyin}
                      placeholder="nǐ hǎo! píngguǒ duōshǎo qián yì jīn?"
                      onChange={(e) => updateTurn(turn.id, { pinyin: e.target.value })}
                      sx={{ flex: 1, minWidth: 0 }}
                    />
                    <AppButton
                      type="button"
                      className="btn"
                      onClick={() => fillPinyin(turn)}
                      title="Tự sinh pinyin"
                      disabled={!turn.hanzi.trim()}
                    >
                      ✨ Pinyin
                    </AppButton>
                  </div>
                </label>
                <label className="dialogue-field">
                  <span>Nghĩa tiếng Việt</span>
                  <AppTextField
                    type="text"
                    fullWidth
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
