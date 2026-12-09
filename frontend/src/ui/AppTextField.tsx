import React from 'react';
import TextField, { TextFieldProps } from '@mui/material/TextField';

/**
 * Ô nhập liệu dùng chung, bọc MUI `TextField`.
 *
 * Mặc định dùng `variant="outlined"` + `size="small"` để khớp các ô nhập cũ
 * (viền `--border`, bo góc 8px, focus màu teal) — style nằm trong `theme.ts`.
 * Dùng `inputRef` (không phải `ref`) khi cần focus vào thẻ `<input>`.
 */
export type AppTextFieldProps = TextFieldProps;

export const AppTextField: React.FC<AppTextFieldProps> = ({
  variant = 'outlined',
  size = 'small',
  ...rest
}) => <TextField {...rest} variant={variant} size={size} />;
