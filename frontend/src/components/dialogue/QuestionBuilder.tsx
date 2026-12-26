import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DialogueQuestion, DialogueQuestionType } from '../../types';
import { AppButton } from '../../ui/AppButton';
import { AppSelect } from '../../ui/AppSelect';
import { AppTextField } from '../../ui/AppTextField';

interface QuestionBuilderProps {
  value: DialogueQuestion[];
  /** Lưu bộ câu hỏi (App persist qua upsertLesson). */
  onSave: (questions: DialogueQuestion[]) => void;
  /** Báo trạng thái chưa lưu cho cha (dirty-guard khi đóng modal). */
  onDirtyChange?: (dirty: boolean) => void;
}

const TYPE_LABELS: Record<DialogueQuestionType, string> = {
  single_choice: 'Trắc nghiệm 1 đáp án',
  multi_choice: 'Trắc nghiệm nhiều đáp án',
  true_false: 'Đúng / Sai',
  fill_blank: 'Điền khuyết',
  ordering: 'Sắp xếp thứ tự',
  short_answer: 'Trả lời ngắn (AI chấm)',
};

function createQuestion(type: DialogueQuestionType, id: number): DialogueQuestion {
  const base: DialogueQuestion = {
    id,
    type,
    prompt: '',
    points: 10,
    explanation: '',
  };
  if (type === 'single_choice' || type === 'multi_choice') {
    base.options = ['', ''];
    base.answer = [];
  } else if (type === 'true_false') {
    base.options = ['Đúng', 'Sai'];
    base.answer = [0];
  } else if (type === 'fill_blank') {
    base.answer = [''];
  } else if (type === 'ordering') {
    base.options = ['', ''];
    base.answer = ['', ''];
  } else if (type === 'short_answer') {
    base.answer = '';
    base.rubric = '';
  }
  return base;
}

function nextId(questions: DialogueQuestion[]): number {
  return questions.reduce((max, question) => Math.max(max, question.id), 0) + 1;
}

function answerIndices(question: DialogueQuestion): number[] {
  if (!Array.isArray(question.answer)) return [];
  return question.answer
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value));
}

function stringList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item ?? ''));
  if (typeof value === 'string' && value) return [value];
  return [];
}

export const QuestionBuilder: React.FC<QuestionBuilderProps> = ({
  value,
  onSave,
  onDirtyChange,
}) => {
  const [draft, setDraft] = useState<DialogueQuestion[]>(value);
  const [dirty, setDirty] = useState(false);
  const [savedAt, setSavedAt] = useState(0);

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

  const questions = draft || [];

  const apply = (next: DialogueQuestion[]) => {
    setDraft(next);
    setDirty(true);
  };

  const update = (id: number, patch: Partial<DialogueQuestion>) => {
    apply(questions.map((question) => (question.id === id ? { ...question, ...patch } : question)));
  };

  const addQuestion = (type: DialogueQuestionType) => {
    apply([...questions, createQuestion(type, nextId(questions))]);
  };

  const removeQuestion = (id: number) => {
    apply(questions.filter((question) => question.id !== id));
  };

  const moveQuestion = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= questions.length) return;
    const next = [...questions];
    [next[index], next[target]] = [next[target], next[index]];
    apply(next);
  };

  const handleSave = () => {
    const cleaned = questions.map((question) => {
      const next: DialogueQuestion = {
        ...question,
        prompt: question.prompt.trim(),
        explanation: question.explanation?.trim() || undefined,
        points: Number(question.points) > 0 ? Math.trunc(Number(question.points)) : 10,
      };
      if (next.type === 'single_choice' || next.type === 'multi_choice') {
        next.options = (question.options || []).map((option) => option.trim());
        next.answer = answerIndices(question);
      } else if (next.type === 'true_false') {
        next.options = ['Đúng', 'Sai'];
        next.answer = answerIndices(question).slice(0, 1);
      } else if (next.type === 'fill_blank') {
        next.answer = stringList(question.answer)
          .map((item) => item.trim())
          .filter(Boolean);
      } else if (next.type === 'ordering') {
        next.options = stringList(question.options).map((item) => item.trim());
        next.answer = stringList(question.answer).map((item) => item.trim());
      } else if (next.type === 'short_answer') {
        next.answer = typeof question.answer === 'string' ? question.answer.trim() : '';
        next.rubric = question.rubric?.trim() || undefined;
      }
      return next;
    });
    onSave(cleaned);
    setDraft(cleaned);
    setDirty(false);
    setSavedAt(Date.now());
  };

  const renderOptions = (question: DialogueQuestion) => {
    const options = question.options || [];
    const answer = answerIndices(question);
    const updateOption = (index: number, text: string) => {
      const next = [...options];
      next[index] = text;
      const patch: Partial<DialogueQuestion> = { options: next };
      if (question.type === 'ordering') {
        patch.answer = next;
      }
      update(question.id, patch);
    };
    const addOption = () => update(question.id, { options: [...options, ''] });
    const removeOption = (index: number) => {
      const next = options.filter((_, i) => i !== index);
      const nextAnswer = answer
        .filter((value) => value !== index)
        .map((value) => (value > index ? value - 1 : value));
      update(question.id, {
        options: next,
        answer: nextAnswer,
        ...(question.type === 'ordering' ? { answer: next } : {}),
      });
    };

    return (
      <div className="qb-options">
        {options.map((option, index) => (
          <div className="qb-option-row" key={index}>
            {question.type === 'multi_choice' ? (
              <input
                type="checkbox"
                checked={answer.includes(index)}
                onChange={() =>
                  update(question.id, {
                    answer: answer.includes(index)
                      ? answer.filter((value) => value !== index)
                      : [...answer, index],
                  })
                }
                title="Đáp án đúng"
              />
            ) : question.type === 'ordering' ? (
              <span className="qb-order-index">{index + 1}</span>
            ) : (
              <input
                type="radio"
                name={`answer-${question.id}`}
                checked={answer[0] === index}
                onChange={() => update(question.id, { answer: [index] })}
                title="Đáp án đúng"
              />
            )}
            <AppTextField
              type="text"
              value={option}
              placeholder={`Lựa chọn ${index + 1}`}
              onChange={(e) => updateOption(index, e.target.value)}
              sx={{ flex: 1 }}
            />
            {(question.type === 'single_choice' || question.type === 'multi_choice') && (
              <AppButton
                type="button"
                className="btn"
                onClick={() => removeOption(index)}
                disabled={options.length <= 2}
                title="Xóa lựa chọn"
              >
                ✕
              </AppButton>
            )}
          </div>
        ))}
        {question.type !== 'ordering' && question.type !== 'true_false' && (
          <AppButton type="button" className="btn" onClick={addOption}>
            ➕ Thêm lựa chọn
          </AppButton>
        )}
      </div>
    );
  };

  return (
    <section className="question-builder">
      <div className="qb-toolbar">
        <div className="qb-add-group">
          <span className="qb-add-label">Thêm câu hỏi:</span>
          {(Object.keys(TYPE_LABELS) as DialogueQuestionType[]).map((type) => (
            <AppButton
              key={type}
              type="button"
              className="btn"
              onClick={() => addQuestion(type)}
            >
              + {TYPE_LABELS[type]}
            </AppButton>
          ))}
        </div>
        <div className="qb-save-group">
          <AppButton
            type="button"
            className="btn btn-primary"
            onClick={handleSave}
            disabled={!dirty}
          >
            💾 Lưu câu hỏi
          </AppButton>
          {!dirty && savedAt > 0 && <span className="dialogue-saved-hint">Đã lưu</span>}
        </div>
      </div>

      {questions.length === 0 ? (
        <div className="empty-state-card" style={{ textAlign: 'center', padding: 32 }}>
          <p style={{ color: 'var(--text-muted)' }}>
            Chưa có câu hỏi nào. Bấm một nút “Thêm câu hỏi” ở trên để bắt đầu.
          </p>
        </div>
      ) : (
        <ol className="qb-list">
          {questions.map((question, index) => (
            <li key={question.id} className="qb-card">
              <div className="qb-card-head">
                <span className="qb-index">#{index + 1}</span>
                <AppSelect
                  value={question.type}
                  sx={{ flex: 1, minWidth: 170 }}
                  options={(Object.keys(TYPE_LABELS) as DialogueQuestionType[]).map((type) => ({
                    value: type,
                    label: TYPE_LABELS[type],
                  }))}
                  onChange={(value) => {
                    const type = value as DialogueQuestionType;
                    const replacement = createQuestion(type, question.id);
                    update(question.id, {
                      ...replacement,
                      prompt: question.prompt,
                      points: question.points,
                    });
                  }}
                />
                <label className="qb-points">
                  Điểm
                  <AppTextField
                    type="number"
                    value={question.points ?? 10}
                    onChange={(e) => update(question.id, { points: Number(e.target.value) })}
                    sx={{ width: 76 }}
                    slotProps={{ htmlInput: { min: 1 } }}
                  />
                </label>
                <div className="qb-card-actions">
                  <AppButton
                    type="button"
                    className="btn"
                    onClick={() => moveQuestion(index, -1)}
                    disabled={index === 0}
                    title="Lên"
                  >
                    ↑
                  </AppButton>
                  <AppButton
                    type="button"
                    className="btn"
                    onClick={() => moveQuestion(index, 1)}
                    disabled={index === questions.length - 1}
                    title="Xuống"
                  >
                    ↓
                  </AppButton>
                  <AppButton
                    type="button"
                    className="btn btn-danger"
                    onClick={() => removeQuestion(question.id)}
                    title="Xóa câu hỏi"
                  >
                    🗑️
                  </AppButton>
                </div>
              </div>

              <label className="dialogue-field">
                <span>Câu hỏi</span>
                <AppTextField
                  fullWidth
                  multiline
                  minRows={2}
                  value={question.prompt}
                  placeholder="vd: Người mua hỏi giá loại quả gì?"
                  onChange={(e) => update(question.id, { prompt: e.target.value })}
                />
              </label>

              {(question.type === 'single_choice' ||
                question.type === 'multi_choice' ||
                question.type === 'true_false' ||
                question.type === 'ordering') &&
                renderOptions(question)}

              {question.type === 'fill_blank' && (
                <label className="dialogue-field">
                  <span>Đáp án đúng (nhiều đáp án cách nhau bằng |)</span>
                  <AppTextField
                    type="text"
                    fullWidth
                    value={stringList(question.answer).join(' | ')}
                    placeholder="vd: 苹果 | táo"
                    onChange={(e) =>
                      update(question.id, {
                        answer: e.target.value.split('|').map((item) => item.trim()),
                      })
                    }
                  />
                </label>
              )}

              {question.type === 'short_answer' && (
                <>
                  <label className="dialogue-field">
                    <span>Đáp án gợi ý (tuỳ chọn)</span>
                    <AppTextField
                      type="text"
                      fullWidth
                      value={typeof question.answer === 'string' ? question.answer : ''}
                      placeholder="vd: Vì mua nhiều"
                      onChange={(e) => update(question.id, { answer: e.target.value })}
                    />
                  </label>
                  <label className="dialogue-field">
                    <span>Rubric chấm điểm (dùng cho AI ở Phase C)</span>
                    <AppTextField
                      fullWidth
                      multiline
                      minRows={2}
                      value={question.rubric || ''}
                      placeholder="vd: Chấp nhận mọi câu nêu ý 'mua số lượng nhiều'."
                      onChange={(e) => update(question.id, { rubric: e.target.value })}
                    />
                  </label>
                </>
              )}

              <label className="dialogue-field">
                <span>Giải thích (hiện sau khi chấm)</span>
                <AppTextField
                  type="text"
                  fullWidth
                  value={question.explanation || ''}
                  placeholder="vd: Câu 1 nhắc '苹果' = táo"
                  onChange={(e) => update(question.id, { explanation: e.target.value })}
                />
              </label>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
};
