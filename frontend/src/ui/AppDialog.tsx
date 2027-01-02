import React, { useRef } from 'react';
import Dialog from '@mui/material/Dialog';
import { nextDialogZIndex } from './dialogStack';

export type AppDialogSize = 'sm' | 'md' | 'lg' | 'xl' | 'full';

const SIZE_WIDTH: Record<Exclude<AppDialogSize, 'full'>, number> = {
  sm: 480,
  md: 840,
  lg: 1200,
  xl: 1400,
};

export interface AppDialogProps {
  open: boolean;
  onClose: () => void;
  /** Chiều rộng tối đa của hộp thoại — mặc định 840px như `.modal-dialog`. */
  width?: number;
  /** Kích thước chuẩn; `width` truyền tay luôn thắng. Mặc định `md` (840px). */
  size?: AppDialogSize;
  /** Cho phép đóng khi bấm nền mờ (mặc định true). */
  closeOnBackdrop?: boolean;
  role?: string;
  /** id của tiêu đề, để trình đọc màn hình đọc đúng tên hộp thoại. */
  labelledBy?: string;
  /** Class tuỳ chọn nối thêm vào `.modal-dialog` (Paper). */
  className?: string;
  children: React.ReactNode;
}

/**
 * Hộp thoại dùng chung, bọc MUI `Dialog`.
 *
 * Vẫn giữ class `.modal-dialog` trên phần giấy và các khối con
 * `.modal-header` / `.modal-body` / `.modal-footer` để CSS hiện có
 * (kể cả bản mobile ở cuối `index.css`) tiếp tục áp dụng.
 *
 * Mỗi lần mở cấp một z-index mới (`dialogStack`) để modal mở sau nằm trên
 * modal mở trước. Trên mobile (<576px), modal lớn (>=640px) chiếm toàn màn hình
 * qua class `.modal-dialog--mobile-full`.
 */
export const AppDialog: React.FC<AppDialogProps> = ({
  open,
  onClose,
  width,
  size = 'md',
  closeOnBackdrop = true,
  role,
  labelledBy,
  className: customClassName,
  children,
}) => {
  const openOrderRef = useRef(0);
  const wasOpenRef = useRef(false);

  if (open && !wasOpenRef.current) {
    openOrderRef.current = nextDialogZIndex();
  }
  wasOpenRef.current = open;

  const zIndex = open && openOrderRef.current ? openOrderRef.current : undefined;
  const isFull = size === 'full';
  const resolvedWidth = isFull ? Number.POSITIVE_INFINITY : width ?? SIZE_WIDTH[size];
  const mobileFull = !isFull && resolvedWidth >= 640;
  const className = [
    'modal-dialog',
    `modal-dialog--${size}`,
    mobileFull ? 'modal-dialog--mobile-full' : '',
    customClassName || '',
  ]
    .filter(Boolean)
    .join(' ');

  const paperStyle: React.CSSProperties = isFull
    ? {
        maxWidth: '100vw',
        width: '100vw',
        height: '100dvh',
        maxHeight: '100dvh',
        margin: 0,
        borderRadius: 0,
        overflowY: 'auto',
      }
    : {
        maxWidth: resolvedWidth,
        maxHeight: '92vh',
        overflowY: 'auto',
        margin: 16,
      };

  return (
    <Dialog
      open={open}
      onClose={(_event, reason) => {
        if (reason === 'backdropClick' && closeOnBackdrop === false) return;
        onClose();
      }}
      keepMounted
      maxWidth={false}
      fullWidth={false}
      sx={zIndex ? { zIndex } : undefined}
      slotProps={{
        paper: {
          className,
          role,
          'aria-labelledby': labelledBy,
          style: paperStyle,
        },
        backdrop: {
          sx: {
            backgroundColor: 'rgba(28, 40, 51, 0.58)',
            backdropFilter: 'blur(2px)',
          },
        },
      }}
    >
      {children}
    </Dialog>
  );
};
