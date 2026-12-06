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
