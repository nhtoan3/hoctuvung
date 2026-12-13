/**
 * Từ khoá đủ điều kiện gọi API: ≥ 2 ký tự Latin, hoặc 1 chữ Hán trở lên.
 * Một ký tự Latin đơn lẻ quá nhiễu nên chỉ hiện gợi ý.
 */
export function isSearchableQuery(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/[\u3400-\u9fff]/.test(trimmed)) return true;
  return trimmed.length >= 2;
}
