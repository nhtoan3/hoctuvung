import React, { useEffect, useRef, useState } from 'react';
import { AppButton } from '../ui/AppButton';
import { AppDialog } from '../ui/AppDialog';
import { AppSelect } from '../ui/AppSelect';
import { AppTextField } from '../ui/AppTextField';

/** Loại bài tạo mới từ popup: từ vựng, hội thoại, ghi chú ngữ pháp hoặc đoạn văn luyện đọc. */
export type CreateLessonKind = 'vocab' | 'dialogue' | 'note' | 'reading';

interface CreateLessonModalProps {
  isOpen: boolean;
  /** Tên folder đích khi tạo bài từ trong folder (để báo bài mới sẽ vào folder nào). */
  folderName?: string;
  onCancel: () => void;
  /**
   * Xử lý khi bấm Tạo. Trả Promise: lỗi (vd sinh đoạn văn thất bại) thì throw
   * để hiện trong modal và giữ modal mở; thành công thì modal tự đóng.
   */
  onSubmit: (input: { name: string; kind: CreateLessonKind }) => Promise<void>;
}

const KIND_OPTIONS = [
  { value: 'vocab', label: '🔤 Từ vựng — bảng từ, flashcard, trắc nghiệm' },
  { value: 'dialogue', label: '💬 Hội thoại — lượt nói, nghe và câu hỏi' },
  { value: 'note', label: '📝 Ngữ pháp — trình soạn thảo lý thuyết ngữ pháp' },
  { value: 'reading', label: '📖 Đoạn văn luyện đọc — AI sinh từ toàn bộ bài của tôi' },
];

/**
 * Popup "Tạo bài" một bước: tên bài học + loại bài học.
 * Chọn loại Đoạn văn thì ô tên bị khóa — AI tự đặt tên bài theo tiêu đề đoạn văn.
 */
export const CreateLessonModal: React.FC<CreateLessonModalProps> = ({
  isOpen,
  folderName,
  onCancel,
  onSubmit,
}) => {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<CreateLessonKind>('vocab');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setName('');
      setKind('vocab');
      setError('');
      setSubmitting(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => nameInputRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  if (!isOpen) return null;

  const isReading = kind === 'reading';

  const handleCancel = () => {
    if (submitting) return;
    onCancel();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const trimmedName = name.trim();
    if (!isReading && !trimmedName) {
      setError('Vui lòng nhập tên bài học.');
      nameInputRef.current?.focus();
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await onSubmit({ name: isReading ? '' : trimmedName, kind });
      onCancel();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tạo được bài. Kiểm tra kết nối API.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppDialog
      open
      onClose={handleCancel}
      width={460}
      role="dialog"
      labelledBy="create-lesson-title"
    >
      <div className="modal-header">
        <div>
          <h2
            id="create-lesson-title"
            style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}
          >
            ➕ Tạo bài
          </h2>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            {folderName
              ? `Bài mới sẽ được thêm vào folder “${folderName}”.`
              : 'Bài mới sẽ được lưu vào mục lưu trữ tạm (Chưa xếp folder). Bạn có thể di chuyển hoặc kéo thả vào thư mục sau.'}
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
            <label className="auth-label" htmlFor="create-lesson-name">
              Tên bài học
            </label>
            <AppTextField
              id="create-lesson-name"
              fullWidth
              inputRef={nameInputRef}
              type="text"
              value={isReading ? '' : name}
              disabled={isReading || submitting}
              placeholder={
                isReading ? 'AI sẽ tự đặt tên theo tiêu đề đoạn văn' : 'vd: Bài 5 - Mua sắm'
              }
              slotProps={{ htmlInput: { maxLength: 80 } }}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError('');
              }}
            />
            {isReading && (
              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                Tên bài sẽ được AI tự đặt theo tiêu đề của đoạn văn. Bước tiếp theo: chọn model
                AI và các bài học dùng để sinh đoạn (đoạn dài khoảng 200–300 chữ Hán).
              </span>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label className="auth-label" htmlFor="create-lesson-kind">
              Loại bài học
            </label>
            <AppSelect
              id="create-lesson-kind"
              fullWidth
              value={kind}
              options={KIND_OPTIONS}
              disabled={submitting}
              onChange={(value) => setKind(value as CreateLessonKind)}
            />
          </div>

          {error && (
            <div className="auth-message error" role="alert">
              {error}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <AppButton type="button" className="btn" onClick={handleCancel} disabled={submitting}>
            Hủy
          </AppButton>
          <AppButton
            type="submit"
            className="btn btn-primary"
            style={{ fontWeight: 700 }}
            disabled={submitting}
          >
            {submitting ? '⏳ Đang tạo…' : isReading ? '📖 Tiếp tục' : 'Tạo bài'}
          </AppButton>
        </div>
      </form>
    </AppDialog>
  );
};
