import React from 'react';
import Dialog from '@mui/material/Dialog';

export interface AppDialogProps {
  open: boolean;
  onClose: () => void;
  /** Chiều rộng tối đa của hộp thoại — mặc định 840px như `.modal-dialog`. */
  width?: number;
  role?: string;
  /** id của tiêu đề, để trình đọc màn hình đọc đúng tên hộp thoại. */
  labelledBy?: string;
  children: React.ReactNode;
}

/**
 * Hộp thoại dùng chung, bọc MUI `Dialog`.
 *
 * Vẫn giữ class `.modal-dialog` trên phần giấy và các khối con
 * `.modal-header` / `.modal-body` / `.modal-footer` để CSS hiện có
 * (kể cả bản mobile ở cuối `index.css`) tiếp tục áp dụng.
 */
export const AppDialog: React.FC<AppDialogProps> = ({
  open,
  onClose,
  width = 840,
  role,
  labelledBy,
  children,
}) => (
  <Dialog
    open={open}
    onClose={onClose}
    keepMounted
    maxWidth={false}
    fullWidth={false}
    slotProps={{
      paper: {
        className: 'modal-dialog',
        role,
        'aria-labelledby': labelledBy,
        style: { maxWidth: width, maxHeight: '92vh', overflowY: 'auto', margin: 16 },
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
