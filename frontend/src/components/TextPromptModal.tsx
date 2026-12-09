import React, { useEffect, useRef, useState } from 'react';
import { AppButton } from '../ui/AppButton';
import { AppDialog } from '../ui/AppDialog';
import { AppTextField } from '../ui/AppTextField';

interface TextPromptModalProps {
  isOpen: boolean;
  title: string;
  description?: string;
  label?: string;
  initialValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  maxLength?: number;
  onCancel: () => void;
  onSubmit: (value: string) => void;
}

/**
 * Hộp thoại nhập một dòng chữ, thay cho window.prompt của trình duyệt.
 */
export const TextPromptModal: React.FC<TextPromptModalProps> = ({
  isOpen,
  title,
  description,
  label,
  initialValue = '',
  placeholder,
  confirmLabel = 'Lưu',
  maxLength = 80,
  onCancel,
  onSubmit,
}) => {
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setValue(initialValue);
      setError('');
    }
  }, [isOpen, initialValue]);

  // Focus + chọn sẵn nội dung cũ để sửa nhanh.
  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) {
      setError(`Vui lòng nhập ${(label || 'nội dung').toLowerCase()}.`);
      inputRef.current?.focus();
      return;
    }
    onSubmit(trimmed);
  };

  return (
    <AppDialog open onClose={onCancel} width={460} role="dialog" labelledBy="text-prompt-title">
      <div className="modal-header">
        <div>
          <h2
            id="text-prompt-title"
            style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}
          >
            {title}
          </h2>
          {description && (
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>{description}</p>
          )}
        </div>
        <button className="modal-close-btn" onClick={onCancel} title="Đóng" type="button">
          ✕
        </button>
      </div>

      <form className="modal-body" onSubmit={handleSubmit}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label className="auth-label" htmlFor="text-prompt-input">
            {label || 'Nội dung'}
          </label>
          <AppTextField
            id="text-prompt-input"
            fullWidth
            inputRef={inputRef}
            type="text"
            value={value}
            placeholder={placeholder}
            slotProps={{ htmlInput: { maxLength } }}
            onChange={(e) => {
              setValue(e.target.value);
              if (error) setError('');
            }}
          />
          {error && <div className="auth-message error">{error}</div>}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <AppButton type="button" className="btn" onClick={onCancel}>
            Hủy
          </AppButton>
          <AppButton type="submit" className="btn btn-primary" style={{ fontWeight: 700 }}>
            {confirmLabel}
          </AppButton>
        </div>
      </form>
    </AppDialog>
  );
};
