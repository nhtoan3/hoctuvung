import { pinyin } from 'pinyin-pro';
import { CHAR_RADICAL_DATA } from '../data/charRadicalData';
import { getRadicalMeta } from './radicalLibrary';

/**
 * Generates toned Pinyin for a Chinese word/phrase.
 */
export function generatePinyin(hanzi: string): string {
  const cleaned = hanzi.trim();
  if (!cleaned) return '';
  try {
    return pinyin(cleaned, { toneType: 'symbol' }).trim();
  } catch {
    return '';
  }
}

/** Ký tự Hán (gồm cả bộ thủ mở rộng) dùng khi tách chữ. */
const HANZI_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u2e80-\u2eff]/u;

export interface RadicalAnalysis {
  /** Chữ Hán được phân tích. */
  char: string;
  /** Bộ thủ chính của chữ. */
  radical: string;
  /** Tên Hán Việt của bộ thủ. */
  name: string;
  /** Ý nghĩa cốt lõi của bộ thủ. */
  meaning: string;
}

/** Trả về tên hiển thị cho một bộ thủ, ưu tiên thư viện admin. */
export function radicalLabel(radical: string): string {
  if (!radical) return '';
  const meta = getRadicalMeta(radical);
  if (meta && meta.name) return `${meta.name} (${radical})`;
  return radical;
}

/**
 * Phân tích bộ thủ cho từng chữ Hán trong một từ/cụm từ.
 * Bộ thủ lấy từ dữ liệu Make Me a Hanzi, tên + nghĩa lấy từ thư viện admin.
 */
export function analyzeRadicals(hanzi: string): RadicalAnalysis[] {
  const chars = Array.from(hanzi).filter((ch) => HANZI_RE.test(ch));
  const seen = new Set<string>();
  const results: RadicalAnalysis[] = [];

  for (const char of chars) {
    const radical = CHAR_RADICAL_DATA[char] || '';
    if (!radical || seen.has(radical)) continue;
    seen.add(radical);
    const meta = getRadicalMeta(radical);
    results.push({
      char,
      radical,
      name: meta?.name || '',
      meaning: meta?.meaning || '',
    });
  }

  return results;
}

/**
 * Best-effort radical detection for a Chinese word, dùng dữ liệu bộ thủ
 * và tên Hán Việt từ thư viện admin (có dự phòng 214 bộ Kangxi).
 */
export function detectRadicals(hanzi: string): string {
  const parts = analyzeRadicals(hanzi).map((entry) => radicalLabel(entry.radical));
  if (parts.length === 0) return '';
  return `bộ ${parts.join(', ')}`;
}

/**
 * Parses a radical string like "bộ nguyệt (月), tiểu (小)" into tag parts.
 */
export function parseRadicalParts(radicals: string): Array<{ prefix: string; char: string; suffix: string }> {
  if (!radicals || !radicals.trim()) return [];
  return radicals
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((part) => {
      const match = part.match(/^(.*?)\(([^)]+)\)(.*)$/);
      if (match) {
        return { prefix: `${match[1]}(`, char: match[2], suffix: `)${match[3]}` };
      }
      return { prefix: part, char: '', suffix: '' };
    });
}
