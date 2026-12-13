/** Trạng thái thu gọn sidebar trái (desktop). */
const LEFT_MENU_COLLAPSED_KEY = 'tuvung_left_menu_collapsed_v1';

export function loadLeftMenuCollapsed(): boolean {
  try {
    return localStorage.getItem(LEFT_MENU_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveLeftMenuCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(LEFT_MENU_COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch {
    // Bỏ qua chế độ riêng tư / localStorage bị chặn.
  }
}

/** Chế độ sáng/tối người dùng đã chọn (null = chưa chọn, dùng mặc định theo hệ thống). */
const COLOR_MODE_KEY = 'tuvung_color_mode_v1';

export type ColorMode = 'light' | 'dark';

export function loadColorMode(): ColorMode | null {
  try {
    const value = localStorage.getItem(COLOR_MODE_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

export function saveColorMode(mode: ColorMode): void {
  try {
    localStorage.setItem(COLOR_MODE_KEY, mode);
  } catch {
    // Bỏ qua chế độ riêng tư / localStorage bị chặn.
  }
}
