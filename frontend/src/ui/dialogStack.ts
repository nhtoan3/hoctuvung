/**
 * Cấp z-index tăng dần cho mỗi lần một `AppDialog` mở, để modal mở sau
 * (kể cả modal con như ConfirmModal/TextPromptModal) luôn nằm trên modal
 * mở trước — MUI `Dialog` mặc định cùng z-index 1300 nên chỉ dựa vào thứ tự
 * DOM sẽ sai khi `keepMounted` giữ portal cũ.
 */

const BASE_Z_INDEX = 1300;
const STEP = 10;

let sequence = 0;

/** Cấp z-index mới cho một modal vừa mở. */
export function nextDialogZIndex(): number {
  sequence += 1;
  return BASE_Z_INDEX + sequence * STEP;
}

/** z-index cao nhất đã cấp (dùng cho lớp phủ toàn màn hình nằm trên modal hiện tại). */
export function getTopDialogZIndex(): number {
  return BASE_Z_INDEX + sequence * STEP;
}
