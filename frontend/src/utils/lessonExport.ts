import * as XLSX from 'xlsx';
import { VocabItem } from '../types';

/** Tên file an toàn cho mọi hệ điều hành. */
function safeFileName(name: string): string {
  const cleaned = (name || '')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || 'bai-hoc';
}

function dateStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Xuất danh sách từ của bài ra Excel 4 cột:
 * Chữ Hán | Pinyin | Nghĩa | Bộ thủ.
 */
export function exportLessonExcel(lessonName: string, items: VocabItem[]): void {
  const rows: string[][] = [
    ['Chữ Hán', 'Pinyin', 'Nghĩa', 'Bộ thủ'],
    ...items.map((item) => [
      item.hanzi || '',
      item.pinyin || '',
      item.meaning || '',
      item.radicals || '',
    ]),
  ];

  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet['!cols'] = [{ wch: 18 }, { wch: 24 }, { wch: 36 }, { wch: 20 }];

  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Tu vung');
  XLSX.writeFile(book, `${safeFileName(lessonName)}-${dateStamp()}.xlsx`);
}

/**
 * Xuất danh sách từ ra file .txt, mỗi dòng `chữ hán - pinyin - nghĩa`.
 * Có BOM UTF-8 để Notepad/Excel đọc đúng tiếng Việt và chữ Hán.
 */
export function exportLessonTxt(lessonName: string, items: VocabItem[]): void {
  const text = items
    .map((item) =>
      [item.hanzi, item.pinyin, item.meaning]
        .map((value) => String(value || '').trim())
        .join(' - ')
    )
    .join('\n');

  const blob = new Blob(['\uFEFF' + text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${safeFileName(lessonName)}-${dateStamp()}.txt`;
  link.click();
  URL.revokeObjectURL(url);
}
