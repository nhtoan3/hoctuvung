import { useEffect, useState } from 'react';
import { ParsedRadicalRow, Radical } from '../types';
import { fetchRadicals } from './apiClient';
import { DEFAULT_RADICALS } from '../data/defaultRadicals';

export interface RadicalMeta {
  /** Chữ bộ thủ gốc (ví dụ 水). */
  radical: string;
  /** Tên Hán Việt (ví dụ thủy). */
  name: string;
  /** Ý nghĩa cốt lõi (ví dụ nước). */
  meaning: string;
  /** Biến thể, phân tách bằng dấu phẩy. */
  variants: string;
}

const metaMap = new Map<string, RadicalMeta>();
const listeners = new Set<() => void>();

let library: Radical[] = [];
let loaded = false;
let loadPromise: Promise<void> | null = null;

function splitVariants(value: string): string[] {
  return String(value || '')
    .split(/[,，、;；/\s]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** Gộp một dòng bộ thủ vào bảng tra cứu theo cả bộ gốc và biến thể. */
function mergeRow(row: ParsedRadicalRow) {
  const radical = row.radical.trim();
  if (!radical) return;

  const meta: RadicalMeta = {
    radical,
    name: row.name.trim(),
    meaning: row.meaning.trim(),
    variants: row.variants.trim(),
  };

  // Bộ gốc luôn thắng dữ liệu cũ.
  metaMap.set(radical, meta);

  for (const variant of splitVariants(row.variants)) {
    if (variant === radical) continue;
    const existing = metaMap.get(variant);
    // 阝 là biến thể của cả 邑 (ấp) và 阜 (phụ) — gộp nghĩa thay vì ghi đè.
    if (existing && existing.radical !== radical) {
      metaMap.set(variant, {
        radical,
        name: [existing.name, meta.name].filter(Boolean).join(' / '),
        meaning: [existing.meaning, meta.meaning].filter(Boolean).join(' / '),
        variants: meta.variants,
      });
    } else {
      metaMap.set(variant, meta);
    }
  }
}

function rebuild(rows: Radical[], useDefaults: boolean) {
  metaMap.clear();
  if (useDefaults) {
    for (const row of DEFAULT_RADICALS) mergeRow(row);
  }
  for (const row of rows) mergeRow(row);
  library = rows;
}

function notify() {
  listeners.forEach((fn) => fn());
}

rebuild([], true);

/** Đăng ký nhận thông báo khi thư viện bộ thủ thay đổi. */
export function subscribeRadicals(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Tải thư viện bộ thủ từ API một lần duy nhất. Nếu lỗi, vẫn giữ 214 bộ mặc
 * định để phần phân tích từ vựng không bị trống.
 */
export function ensureRadicalsLoaded(): Promise<void> {
  if (loaded) return Promise.resolve();
  if (loadPromise) return loadPromise;

  loadPromise = fetchRadicals()
    .then((rows) => {
      rebuild(rows, false);
      loaded = true;
      notify();
    })
    .catch(() => {
      loaded = true;
    })
    .finally(() => {
      loadPromise = null;
    });

  return loadPromise;
}

/** Tải lại danh sách và cập nhật cache (dùng sau khi admin sửa). */
export async function refreshRadicals(): Promise<Radical[]> {
  const rows = await fetchRadicals();
  rebuild(rows, false);
  loaded = true;
  notify();
  return rows;
}

/** Cập nhật cache tại chỗ sau khi admin lưu/xoá để không phải gọi lại API. */
export function applyRadicals(rows: Radical[]) {
  rebuild(rows, false);
  loaded = true;
  notify();
}

export function getRadicals(): Radical[] {
  return library;
}

/** Tra cứu tên Hán Việt + ý nghĩa của một chữ bộ thủ / biến thể. */
export function getRadicalMeta(char: string): RadicalMeta | null {
  if (!char) return null;
  return metaMap.get(char.trim()) || null;
}

/** Hook theo dõi thư viện; tự tải dữ liệu ở lần dùng đầu tiên. */
export function useRadicalLibrary(): number {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const unsubscribe = subscribeRadicals(() => setTick((value) => value + 1));
    ensureRadicalsLoaded();
    return unsubscribe;
  }, []);

  return tick;
}
