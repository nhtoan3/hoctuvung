import * as XLSX from 'xlsx';
import mammoth from 'mammoth';
import { ParsedRadicalRow, ParsedVocabRow } from '../types';
import { detectRadicals, generatePinyin } from './chineseHelpers';

const HEADER_KEYWORDS = ['stt', 'từ vựng', 'tu vung', 'hanzi', 'chữ hán', 'chu han', 'nghĩa', 'nghia', 'meaning', 'pinyin'];

function isHeaderRow(cells: string[]): boolean {
  const joined = cells.join(' ').toLowerCase();
  const matches = HEADER_KEYWORDS.filter((kw) => joined.includes(kw));
  return matches.length >= 2 || (cells.length >= 1 && HEADER_KEYWORDS.includes(cells[0].trim().toLowerCase()));
}

function hasChineseChar(str: string): boolean {
  return /[\u4e00-\u9fff]/.test(str);
}

function enrichRow(hanzi: string, meaning: string, pinyin = '', radicals = ''): ParsedVocabRow {
  const cleanHanzi = hanzi.trim();
  const cleanMeaning = meaning.trim();
  const cleanPinyin = pinyin.trim() || generatePinyin(cleanHanzi);
  const cleanRadicals = radicals.trim() || detectRadicals(cleanHanzi);
  return {
    hanzi: cleanHanzi,
    pinyin: cleanPinyin,
    meaning: cleanMeaning,
    radicals: cleanRadicals,
  };
}

/**
 * Parse manual/pasted text lines such as:
 *   有 - Có
 *   多少 - Bao nhiêu
 *   有 | Có
 *   有 - yǒu - Có
 */
export function parseManualText(text: string): ParsedVocabRow[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const results: ParsedVocabRow[] = [];

  for (const line of lines) {
    let parts: string[] = [];

    if (line.includes('|')) {
      parts = line.split('|').map((p) => p.trim());
    } else if (line.includes('\t')) {
      parts = line.split('\t').map((p) => p.trim());
    } else if (/\s[-–—]\s/.test(line)) {
      parts = line.split(/\s[-–—]\s/).map((p) => p.trim());
    } else if (line.includes('-')) {
      const idx = line.indexOf('-');
      parts = [line.slice(0, idx).trim(), line.slice(idx + 1).trim()];
    } else if (line.includes(':')) {
      const idx = line.indexOf(':');
      parts = [line.slice(0, idx).trim(), line.slice(idx + 1).trim()];
    } else {
      continue;
    }

    // Remove leading STT number if present (e.g. "1 | 有 | Có")
    if (parts.length >= 3 && /^\d+\.?$/.test(parts[0])) {
      parts = parts.slice(1);
    }

    if (isHeaderRow(parts)) continue;
    if (parts.length < 2) continue;

    if (parts.length === 2) {
      const [hanzi, meaning] = parts;
      if (hanzi && meaning) {
        results.push(enrichRow(hanzi, meaning));
      }
    } else if (parts.length === 3) {
      // Could be hanzi | pinyin | meaning OR hanzi | meaning | radicals
      const [c0, c1, c2] = parts;
      if (!c0) continue;
      // Heuristic: if c1 has no Vietnamese diacritics / looks like pinyin or c2 is meaning
      if (/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]/i.test(c1) || /^[a-zA-Z\s'’]+$/.test(c1)) {
        results.push(enrichRow(c0, c2, c1));
      } else {
        results.push(enrichRow(c0, c1, '', c2));
      }
    } else {
      const [hanzi, pinyin, meaning, radicals] = parts;
      if (hanzi && meaning) {
        results.push(enrichRow(hanzi, meaning, pinyin, radicals));
      }
    }
  }

  return results;
}

/**
 * Parse Excel (.xlsx, .xls, .csv) file into vocabulary rows.
 */
export async function parseExcelFile(file: File): Promise<ParsedVocabRow[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) return [];

  const sheet = workbook.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });

  const results: ParsedVocabRow[] = [];

  for (const rawRow of rows) {
    if (!Array.isArray(rawRow)) continue;
    let cells = rawRow.map((c) => String(c ?? '').trim()).filter((c, idx, arr) => {
      // Keep non-empty cells, or keep structure if needed
      return c !== '' || idx < arr.length;
    });
    // Trim trailing empty cells
    while (cells.length > 0 && cells[cells.length - 1] === '') {
      cells.pop();
    }
    if (cells.length === 0) continue;

    // If first cell is a single string containing "有 | Có" or "有 - Có"
    if (cells.length === 1) {
      const singleParsed = parseManualText(cells[0]);
      results.push(...singleParsed);
      continue;
    }

    // Skip leading STT column if numeric
    if (cells.length >= 3 && /^\d+$/.test(cells[0])) {
      cells = cells.slice(1);
    }

    if (isHeaderRow(cells)) continue;

    const nonEmpty = cells.filter(Boolean);
    if (nonEmpty.length < 2) continue;

    if (nonEmpty.length === 2) {
      const [col0, col1] = nonEmpty;
      if (hasChineseChar(col1) && !hasChineseChar(col0)) {
        results.push(enrichRow(col1, col0));
      } else {
        results.push(enrichRow(col0, col1));
      }
    } else if (nonEmpty.length === 3) {
      const [c0, c1, c2] = nonEmpty;
      if (/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]/i.test(c1) || /^[a-zA-Z\s'’]+$/.test(c1)) {
        results.push(enrichRow(c0, c2, c1));
      } else {
        results.push(enrichRow(c0, c1, '', c2));
      }
    } else {
      results.push(enrichRow(nonEmpty[0], nonEmpty[2], nonEmpty[1], nonEmpty[3] || ''));
    }
  }

  return results;
}

/**
 * Parse Word (.docx) file into vocabulary rows.
 * Supports both paragraphs ("有 - Có") and Word tables ("有 | Có").
 */
export async function parseWordFile(file: File): Promise<ParsedVocabRow[]> {
  const buffer = await file.arrayBuffer();
  const { value: html } = await mammoth.convertToHtml({ arrayBuffer: buffer });

  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const results: ParsedVocabRow[] = [];

  // 1. Parse tables if present
  const tables = doc.querySelectorAll('table');
  tables.forEach((table) => {
    const trs = table.querySelectorAll('tr');
    trs.forEach((tr) => {
      let cells = Array.from(tr.querySelectorAll('td, th')).map((td) =>
        (td.textContent || '').trim()
      );
      if (cells.length >= 3 && /^\d+$/.test(cells[0])) {
        cells = cells.slice(1);
      }
      if (isHeaderRow(cells)) return;
      const nonEmpty = cells.filter(Boolean);
      if (nonEmpty.length === 2) {
        results.push(enrichRow(nonEmpty[0], nonEmpty[1]));
      } else if (nonEmpty.length === 3) {
        results.push(enrichRow(nonEmpty[0], nonEmpty[2], nonEmpty[1]));
      } else if (nonEmpty.length >= 4) {
        results.push(enrichRow(nonEmpty[0], nonEmpty[2], nonEmpty[1], nonEmpty[3]));
      }
    });
  });

  // 2. Parse paragraphs / list items outside tables
  const textBlocks: string[] = [];
  doc.querySelectorAll('p, li').forEach((el) => {
    if (el.closest('table')) return;
    const txt = (el.textContent || '').trim();
    if (txt) textBlocks.push(txt);
  });

  if (textBlocks.length > 0) {
    results.push(...parseManualText(textBlocks.join('\n')));
  }

  // Fallback to raw text if HTML yielded nothing
  if (results.length === 0) {
    const { value: rawText } = await mammoth.extractRawText({ arrayBuffer: buffer });
    results.push(...parseManualText(rawText));
  }

  return results;
}

// ============================================================
// Import thư viện bộ thủ (Bộ thủ | Biến thể | Tên Hán Việt | Ý nghĩa)
// ============================================================

const RADICAL_HEADER_HINTS = [
  'bộ thủ',
  'bo thu',
  'biến thể',
  'bien the',
  'hán việt',
  'han viet',
  'ý nghĩa',
  'y nghia',
  'radical',
  'variant',
  'meaning',
];

function isRadicalHeader(cells: string[]): boolean {
  const labels = cells.map((cell) => cell.trim().toLowerCase()).filter(Boolean);
  if (labels.length === 0) return false;

  const first = labels[0];
  if (['bộ thủ', 'bo thu', 'bộ', 'radical', '部首'].includes(first)) return true;

  // Chỉ coi là header khi có ít nhất 2 nhãn cột, tránh bỏ nhầm dòng dữ liệu
  // có chứa chữ "ý nghĩa" trong phần nghĩa.
  const matches = labels.filter((label) =>
    RADICAL_HEADER_HINTS.some((keyword) => label.includes(keyword))
  );
  return matches.length >= 2;
}

function toRadicalRow(rawCells: unknown[]): ParsedRadicalRow | null {
  let cells = rawCells.map((cell) => String(cell ?? '').trim());
  while (cells.length > 0 && cells[cells.length - 1] === '') cells.pop();
  if (cells.length === 0) return null;

  // Bỏ cột STT nếu có.
  if (cells.length >= 3 && /^\d+\.?$/.test(cells[0])) cells = cells.slice(1);
  if (isRadicalHeader(cells)) return null;

  const [radical = '', variants = '', name = '', meaning = ''] = cells;
  if (!radical) return null;

  return {
    radical,
    variants,
    name: name || radical,
    meaning,
  };
}

/**
 * Parse văn bản dán tay, mỗi dòng một bộ thủ:
 *   日 |  | nhật | mặt trời
 *   水	氵	thủy	nước
 *   心 - 忄 - tâm - tim, lòng
 */
export function parseRadicalText(text: string): ParsedRadicalRow[] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const results: ParsedRadicalRow[] = [];
  for (const line of lines) {
    let cells: string[];
    if (line.includes('|')) {
      cells = line.split('|');
    } else if (line.includes('\t')) {
      cells = line.split('\t');
    } else if (/\s[-–—]\s/.test(line)) {
      cells = line.split(/\s[-–—]\s/);
    } else if (line.includes(';')) {
      cells = line.split(';');
    } else if (line.includes(':')) {
      cells = line.split(':');
    } else {
      continue;
    }

    const row = toRadicalRow(cells);
    if (row) results.push(row);
  }
  return results;
}

/** Parse file Excel/CSV thành danh sách bộ thủ. */
export async function parseRadicalExcelFile(file: File): Promise<ParsedRadicalRow[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) return [];

  const sheet = workbook.Sheets[firstSheetName];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
  const results: ParsedRadicalRow[] = [];
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const parsed = toRadicalRow(row);
    if (parsed) results.push(parsed);
  }
  return results;
}

/** Parse file Word (.docx) thành danh sách bộ thủ. */
export async function parseRadicalWordFile(file: File): Promise<ParsedRadicalRow[]> {
  const buffer = await file.arrayBuffer();
  const { value: html } = await mammoth.convertToHtml({ arrayBuffer: buffer });
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const results: ParsedRadicalRow[] = [];

  doc.querySelectorAll('table tr').forEach((tr) => {
    const cells = Array.from(tr.querySelectorAll('td, th')).map((td) =>
      (td.textContent || '').trim()
    );
    const parsed = toRadicalRow(cells);
    if (parsed) results.push(parsed);
  });

  const textBlocks: string[] = [];
  doc.querySelectorAll('p, li').forEach((el) => {
    if (el.closest('table')) return;
    const txt = (el.textContent || '').trim();
    if (txt) textBlocks.push(txt);
  });
  if (textBlocks.length > 0) {
    results.push(...parseRadicalText(textBlocks.join('\n')));
  }

  if (results.length === 0) {
    const { value: rawText } = await mammoth.extractRawText({ arrayBuffer: buffer });
    results.push(...parseRadicalText(rawText));
  }

  return results;
}
