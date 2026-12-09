import React, { useEffect, useRef } from 'react';
import { AppButton } from '../ui/AppButton';
import { AppDialog } from '../ui/AppDialog';

export type ConfirmResult = 'confirm' | 'cancel' | 'third';

interface ConfirmModalProps {
  isOpen: boolean;
  title: string;
  message?: React.ReactNode;
  confirmLabel?: string;
  /** Nhãn nút thứ ba (tuỳ chọn), nằm giữa Hủy và Xác nhận. */
  thirdLabel?: string;
  /** `null` để ẩn nút Hủy — hộp thoại chỉ còn 1 nút (dạng thông báo). */
  cancelLabel?: string | null;
  danger?: boolean;
  onConfirm: () => void;
  onThird?: () => void;
  onCancel: () => void;
}

/**
 * Hộp thoại xác nhận / thông báo, thay cho window.confirm và window.alert.
 */
export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  title,
  message,
  confirmLabel = 'Đồng ý',
  thirdLabel,
  cancelLabel = 'Hủy',
  danger = false,
  onConfirm,
  onThird,
  onCancel,
}) => {
  const confirmRef = useRef<HTMLButtonElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      // Với hành động nguy hiểm, đặt focus vào Hủy để tránh Enter xóa nhầm.
      (danger && cancelLabel ? cancelRef.current : confirmRef.current)?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [isOpen, danger, cancelLabel]);

  if (!isOpen) return null;

  return (
    <AppDialog
      open
      onClose={onCancel}
      width={460}
      role="alertdialog"
      labelledBy="confirm-modal-title"
    >
      <div className="modal-header">
        <h2
          id="confirm-modal-title"
          style={{ fontSize: '1.06rem', color: 'var(--primary)', fontWeight: 700 }}
        >
          {title}
        </h2>
        <button className="modal-close-btn" onClick={onCancel} title="Đóng" type="button">
          ✕
        </button>
      </div>

      <div className="modal-body">
        {message && (
          <p
            style={{
              fontSize: '0.88rem',
              lineHeight: 1.55,
              color: 'var(--text)',
              whiteSpace: 'pre-line',
              margin: 0,
            }}
          >
            {message}
          </p>
        )}

        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            flexWrap: 'wrap',
            gap: 8,
            marginTop: 18,
          }}
        >
          {cancelLabel !== null && (
            <AppButton ref={cancelRef} type="button" className="btn" onClick={onCancel}>
              {cancelLabel}
            </AppButton>
          )}
          {thirdLabel && (
            <AppButton type="button" className="btn" onClick={onThird}>
              {thirdLabel}
            </AppButton>
          )}
          <AppButton
            ref={confirmRef}
            type="button"
            className={`btn ${danger ? 'btn-danger-solid' : 'btn-primary'}`}
            style={{ fontWeight: 700 }}
            onClick={onConfirm}
          >
            {confirmLabel}
          </AppButton>
        </div>
      </div>
    </AppDialog>
  );
};
