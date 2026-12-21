import { EMPTY_GRAMMAR_DOC, GrammarDoc, GrammarDocNode } from '../types';

/** Giới hạn độ dài JSON của document (ký tự), khớp backend/src/domain/grammarDoc.ts. */
export const MAX_GRAMMAR_DOC_CHARS = 100_000;

/** Số đoạn mỗi trang mặc định của nội dung bài Ngữ pháp (khớp `usePagination`). */
export const DEFAULT_GRAMMAR_PAGE_SIZE = 10;

/** Lựa chọn số đoạn mỗi trang trong `TablePagination` (0 = tất cả). */
export const GRAMMAR_PAGE_SIZE_OPTIONS = [5, 10, 15, 20, 0];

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
