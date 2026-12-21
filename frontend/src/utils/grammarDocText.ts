import { EMPTY_GRAMMAR_DOC, GrammarDoc, GrammarDocNode } from '../types';

/** Giới hạn độ dài JSON của document (ký tự), khớp backend/src/domain/grammarDoc.ts. */
export const MAX_GRAMMAR_DOC_CHARS = 100_000;

/** Số đoạn mỗi trang mặc định của nội dung bài Ngữ pháp. */
export const DEFAULT_GRAMMAR_PAGE_SIZE = 15;

/** Số đoạn mỗi trang khi bật phóng to trang (toàn màn hình). */
export const ZOOMED_GRAMMAR_PAGE_SIZE = 20;

/** Danh sách trang kiểu Word: `1, 2, … n`, rút gọn bằng `'ellipsis'` khi nhiều trang. */
export function buildGrammarPageList(
  currentPage: number,
  totalPages: number,
): Array<number | 'ellipsis'> {
  const total = Math.max(1, totalPages);
  const current = Math.min(Math.max(1, currentPage), total);
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);
  if (left > 2) pages.push('ellipsis');
  for (let p = left; p <= right; p += 1) pages.push(p);
  if (right < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

/**
 * Trích văn bản thuần từ document để cập nhật trích đoạn ở danh sách ngay
 * (tinh thần giống `grammarDocToText` ở backend; server vẫn là nguồn dẫn xuất).
 */
export function grammarDocToPlainText(doc: GrammarDoc | undefined): string {
  if (!doc || doc.type !== 'doc') return '';
  const parts: string[] = [];
  const walk = (nodes: GrammarDocNode[]) => {
    for (const node of nodes) {
      if (node.type === 'text') {
        parts.push(node.text ?? '');
      } else if (node.type === 'hardBreak' || node.type === 'horizontalRule') {
        parts.push('\n');
      } else {
        if (node.content) walk(node.content);
        parts.push('\n');
      }
    }
  };
  walk(Array.isArray(doc.content) ? doc.content : []);
  return parts.join('').replace(/\n{3,}/g, '\n\n').trim();
}

/** Document ngữ pháp coi như rỗng khi không có ký tự văn bản nào. */
export function isGrammarDocEmpty(doc: GrammarDoc | undefined): boolean {
  return grammarDocToPlainText(doc).trim() === '';
}

/** Các block cấp cao nhất của document (đơn vị để phân trang). */
export function grammarDocBlocks(doc: GrammarDoc | undefined): GrammarDocNode[] {
  if (!doc || doc.type !== 'doc' || !Array.isArray(doc.content)) return [];
  return doc.content.filter(
    (node): node is GrammarDocNode => Boolean(node) && typeof node === 'object',
  );
}

export interface GrammarPageInfo {
  showAll: boolean;
  totalPages: number;
  currentPage: number;
  start: number;
  end: number;
}

/** Tính trang hiện tại (1-based) và khoảng block của trang, cùng công thức với `TablePagination`. */
export function grammarPageInfo(total: number, page: number, pageSize: number): GrammarPageInfo {
  const showAll = pageSize <= 0;
  const safeTotal = Math.max(0, total);
  const totalPages = showAll ? 1 : Math.max(1, Math.ceil(safeTotal / pageSize));
  const currentPage = showAll ? 1 : Math.min(Math.max(1, page), totalPages);
  const start = showAll ? 0 : (currentPage - 1) * pageSize;
  const end = showAll ? safeTotal : Math.min(start + pageSize, safeTotal);
  return { showAll, totalPages, currentPage, start, end };
}

/** Document cho một trang (cắt từ `start` tới `end`); trang rỗng dùng document rỗng mặc định. */
export function grammarPageDoc(
  blocks: GrammarDocNode[],
  start: number,
  end: number,
): GrammarDoc {
  const slice = blocks.slice(start, end);
  if (!slice.length) return EMPTY_GRAMMAR_DOC;
  return { type: 'doc', content: slice };
}
