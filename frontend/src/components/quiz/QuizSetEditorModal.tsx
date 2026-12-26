import React, { useEffect, useMemo, useState } from 'react';
import { ConfirmModal } from '../ConfirmModal';
import { QuizQuestionType, QuizSet } from '../../types';
import { AppButton } from '../../ui/AppButton';
import { AppDialog } from '../../ui/AppDialog';
import { AppTextField } from '../../ui/AppTextField';
import { LoadingOverlay } from '../LoadingOverlay';
import {
  loadStoredReadingModel,
  ReadingModelSelect,
  resolveValidReadingModel,
  useReadingModels,
} from '../reading/ReadingModelSelect';

const QUIZ_COUNTS = [20, 30, 50];

/** Các dạng câu hỏi chọn được khi tạo bài quiz. */
export const QUIZ_TYPE_OPTIONS: { value: QuizQuestionType; icon: string; label: string; hint: string }[] = [
  {
    value: 'mcq',
    icon: '🧠',
    label: 'Trắc nghiệm từ vựng',
    hint: 'Trộn hai hướng Hán → chọn nghĩa và Nghĩa → chọn Hán tự.',
  },
  {
    value: 'ordering',
    icon: '🧩',
    label: 'Sắp xếp câu',
    hint: 'AI biên câu tự nhiên quanh từ đích, xáo các miếng ghép để bạn xếp lại.',
  },
  {
    value: 'reading',
    icon: '📖',
    label: 'Đoạn văn đọc hiểu và trả lời câu hỏi',
    hint: '1 đoạn văn 200–300 chữ Hán kèm câu hỏi; bạn gõ câu trả lời bằng tiếng Trung và AI chấm (cộng thêm, không trừ số câu đã chọn).',
  },
  {
    value: 'translation',
    icon: '✍️',
    label: 'Tự luận dịch Hán ↔ Nghĩa',
    hint: 'Hiện chữ Hán để gõ nghĩa tiếng Việt, hoặc hiện nghĩa để gõ chữ Hán; AI chấm tương đương nghĩa.',
  },
];

export function quizTypeLabel(type: QuizQuestionType): string {
  const found = QUIZ_TYPE_OPTIONS.find((option) => option.value === type);
  return found ? `${found.icon} ${found.label}` : type;
}

export function quizTypeShortLabel(type: QuizQuestionType): string {
  if (type === 'mcq') return '🧠 Trắc nghiệm';
  if (type === 'ordering') return '🧩 Sắp xếp câu';
  if (type === 'reading') return '📖 Đọc hiểu';
  return '✍️ Dịch Hán ↔ Nghĩa';
}

interface QuizSetEditorModalProps {
  open: boolean;
  folderId: string | null;
  folderName?: string;
  initial?: QuizSet | null;
  onCancel: () => void;
  onSave: (input: {
    id?: string;
    folderId: string | null;
    name: string;
    types: QuizQuestionType[];
    questionCount: number;
    model: string;
  }) => Promise<void>;
}

/** Popup tạo/sửa bài quiz: tên, các dạng câu hỏi, tổng số câu và model AI. */
export const QuizSetEditorModal: React.FC<QuizSetEditorModalProps> = ({
  open,
  folderId,
  folderName,
  initial,
  onCancel,
  onSave,
}) => {
  const { models, defaultModel } = useReadingModels(open);
  const [name, setName] = useState('');
  const [types, setTypes] = useState<QuizQuestionType[]>(['mcq']);
  const [count, setCount] = useState(20);
  const [model, setModel] = useState(() => loadStoredReadingModel());
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(initial?.name || '');
    setTypes(initial?.types?.length ? [...initial.types] : ['mcq']);
    setCount(initial?.questionCount || 20);
    setModel(initial?.model ?? loadStoredReadingModel());
    setError('');
    setSubmitting(false);
    setConfirmOpen(false);
  }, [open, initial]);

  useEffect(() => {
    if (models.length > 0) {
      setModel((prev) => resolveValidReadingModel(prev, models));
    }
  }, [models]);

  const [confirmOpen, setConfirmOpen] = useState(false);

  const isDirty = useMemo(() => {
    const baseName = initial?.name || '';
    const baseTypes = initial?.types?.length ? [...initial.types].sort().join(',') : 'mcq';
    const baseCount = initial?.questionCount || 20;
    return (
      name !== baseName ||
      [...types].sort().join(',') !== baseTypes ||
      count !== baseCount
    );
  }, [initial, name, types, count]);

  const usesAi = useMemo(
    () => types.some((type) => type === 'ordering' || type === 'reading'),
    [types]
  );

  if (!open) return null;

  const toggleType = (type: QuizQuestionType) => {
    setTypes((prev) =>
      prev.includes(type) ? prev.filter((item) => item !== type) : [...prev, type]
    );
    if (error) setError('');
  };

  const handleCancel = () => {
    if (submitting) return;
    if (isDirty) {
      setConfirmOpen(true);
      return;
    }
    onCancel();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Vui lòng nhập tên bài quiz.');
      return;
    }
    if (types.length === 0) {
      setError('Chọn ít nhất một dạng câu hỏi cho bài quiz.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await onSave({
        ...(initial?.id ? { id: initial.id } : {}),
        folderId: initial ? initial.folderId : folderId,
        name: trimmedName,
        types,
        questionCount: count,
        model: model || '',
      });
      onCancel();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Không lưu được bài quiz.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppDialog
      open
      onClose={handleCancel}
      width={600}
      role="dialog"
      labelledBy="quiz-set-editor-title"
    >
      <ConfirmModal
        isOpen={confirmOpen}
        title="Bỏ thay đổi chưa lưu?"
        message="Bạn có muốn bỏ thay đổi mà không lưu?"
        confirmLabel="Bỏ thay đổi"
        cancelLabel="Quay lại"
        danger={false}
        onConfirm={() => {
          setConfirmOpen(false);
          onCancel();
        }}
        onCancel={() => setConfirmOpen(false)}
      />
      <LoadingOverlay
        show={submitting}
        label={
          usesAi
            ? `🤖 ${model || 'AI mặc định'} đang phân tích và soạn câu hỏi cho bài quiz…`
            : 'Đang tạo câu hỏi và lưu bài quiz…'
        }
      />
      <div className="modal-header">
        <div>
          <h2
            id="quiz-set-editor-title"
            style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}
          >
            {initial ? '✏️ Sửa bài quiz' : '➕ Tạo bài quiz'}
          </h2>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            {initial
              ? 'Đổi tên/folder giữ nguyên bộ câu hỏi đã soạn; đổi dạng câu hỏi, số câu hoặc model AI sẽ soạn lại bộ câu hỏi.'
              : folderName
                ? `Bài quiz mới sẽ nằm trong folder “${folderName}”. Khi lưu, hệ thống soạn sẵn toàn bộ câu hỏi và lưu lại để lần sau bấm vào là làm được ngay.`
                : 'Bài quiz mới sẽ nằm ở mục “Bài quiz chưa xếp folder” (có thể đưa vào folder sau). Khi lưu, hệ thống soạn sẵn toàn bộ câu hỏi và lưu lại để lần sau bấm vào là làm được ngay.'}
          </p>
        </div>
        <button
          className="modal-close-btn"
          onClick={handleCancel}
          title="Đóng"
          type="button"
          disabled={submitting}
        >
          ✕
        </button>
      </div>

      <form className="modal-body" onSubmit={handleSubmit}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label className="auth-label" htmlFor="quiz-set-name">
              Tên bài quiz
            </label>
            <AppTextField
              id="quiz-set-name"
              fullWidth
              type="text"
              value={name}
              disabled={submitting}
              placeholder="vd: Quiz ôn tập tuần 1"
              slotProps={{ htmlInput: { maxLength: 120 } }}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError('');
              }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span className="auth-label">Các dạng câu hỏi</span>
            <div className="quiz-type-options">
              {QUIZ_TYPE_OPTIONS.map((option) => {
                const checked = types.includes(option.value);
                return (
                  <label
                    key={option.value}
                    className={`quiz-type-option ${checked ? 'is-checked' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={submitting}
                      onChange={() => toggleType(option.value)}
                    />
                    <span className="quiz-type-option-body">
                      <strong>
                        {option.icon} {option.label}
                      </strong>
                      <span>{option.hint}</span>
                    </span>
                  </label>
                );
              })}
            </div>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Chọn nhiều dạng sẽ chia đều số câu đã chọn cho các dạng đó; đọc hiểu luôn là một đoạn
              văn riêng kèm câu hỏi cộng thêm.
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="auth-label">Tổng số câu</span>
            <div className="quiz-count-row" role="group" aria-label="Chọn số câu">
              {QUIZ_COUNTS.map((value) => (
                <button
                  key={value}
                  type="button"
                  className={`quiz-count-btn ${count === value ? 'active' : ''}`}
                  disabled={submitting}
                  aria-pressed={count === value}
                  onClick={() => setCount(value)}
                >
                  {value} câu
                </button>
              ))}
            </div>
          </div>

          {usesAi && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="auth-label">Model AI</span>
              <ReadingModelSelect
                value={model}
                onChange={(next) => setModel(next)}
                models={models}
                defaultModel={defaultModel}
                disabled={submitting}
              />
            </div>
          )}

          {error && (
            <div className="auth-message error" role="alert">
              {error}
            </div>
          )}

          <div className="modal-footer" style={{ padding: '4px 0 0', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <AppButton type="button" className="btn" onClick={handleCancel} disabled={submitting}>
              Hủy
            </AppButton>
            <AppButton type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting
                ? usesAi
                  ? '⏳ AI đang soạn câu hỏi…'
                  : '⏳ Đang tạo câu hỏi…'
                : initial
                  ? '💾 Lưu thay đổi'
                  : '💾 Lưu & soạn câu hỏi'}
            </AppButton>
          </div>
        </div>
      </form>
    </AppDialog>
  );
};
