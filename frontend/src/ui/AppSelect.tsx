import React from 'react';
import MenuItem from '@mui/material/MenuItem';
import Select, { SelectProps } from '@mui/material/Select';

export interface AppSelectOption {
  value: string;
  label: React.ReactNode;
  disabled?: boolean;
}

export type AppSelectProps = Omit<SelectProps<string>, 'children' | 'value' | 'onChange'> & {
  value: string;
  options: AppSelectOption[];
  onChange: (value: string) => void;
};

/**
 * Ô chọn dùng chung, bọc MUI `Select`.
 *
 * Nhận danh sách `options` thay vì tự render `<MenuItem>`, để chỗ gọi không phải
 * import MUI và giữ nguyên dạng code cũ (`value` / `onChange`).
 */
export const AppSelect: React.FC<AppSelectProps> = ({
  value,
  options,
  onChange,
  size = 'small',
  ...rest
}) => (
  <Select
    {...rest}
    size={size}
    value={value}
    onChange={(event) => onChange(String(event.target.value))}
  >
    {options.map((option) => (
      <MenuItem key={option.value} value={option.value} disabled={option.disabled}>
        {option.label}
      </MenuItem>
    ))}
  </Select>
);
