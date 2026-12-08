import React from 'react';
import Button, { ButtonProps } from '@mui/material/Button';

/**
 * Nút dùng chung bọc MUI `Button`.
 *
 * Các class cũ (`btn`, `btn-primary`, `btn-danger`, `btn-danger-solid`, `active`)
 * được map sang `variant` / `color` của MUI, đồng thời vẫn giữ lại class để các
 * rule layout hiện có (`.btn`, `.toolbar-group .btn`, `.radical-actions .btn`, …)
 * tiếp tục hoạt động.
 */
export type AppButtonProps = ButtonProps;

export const AppButton: React.FC<AppButtonProps> = ({
  className,
  variant,
  color,
  ...rest
}) => {
  const rawClassName = typeof className === 'string' ? className : '';
  const tokens = new Set(rawClassName.split(/\s+/).filter(Boolean));

  let nextVariant: ButtonProps['variant'] = variant ?? 'outlined';
  let nextColor: ButtonProps['color'] = color ?? 'inherit';

  if (tokens.has('btn-primary') || tokens.has('active')) {
    nextVariant = 'contained';
    nextColor = 'primary';
  }

  if (tokens.has('btn-danger-solid')) {
    nextVariant = 'contained';
    nextColor = 'error';
  } else if (tokens.has('btn-danger')) {
    nextVariant = 'outlined';
    nextColor = 'error';
  }

  return (
    <Button
      {...rest}
      className={rawClassName || undefined}
      variant={nextVariant}
      color={nextColor}
    />
  );
};
