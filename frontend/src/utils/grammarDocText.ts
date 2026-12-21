import { EMPTY_GRAMMAR_DOC, GrammarDoc, GrammarDocNode } from '../types';

/** Giới hạn độ dài JSON của document (ký tự), khớp backend/src/domain/grammarDoc.ts. */
export const MAX_GRAMMAR_DOC_CHARS = 100_000;

/** Số đoạn mỗi lần tải thêm (infinite scroll) của nội dung bài Ngữ pháp. */
export const DEFAULT_GRAMMAR_CHUNK_SIZE = 15;

/** Số đoạn mỗi lần tải khi bật phóng to trang (toàn màn hình). */
export const ZOOMED_GRAMMAR_CHUNK_SIZE = 20;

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

/** Các block cấp cao nhất của document (đơn vị chia lô khi cuộn vô hạn). */
export function grammarDocBlocks(doc: GrammarDoc | undefined): GrammarDocNode[] {
  if (!doc || doc.type !== 'doc' || !Array.isArray(doc.content)) return [];
  return doc.content.filter(
    (node): node is GrammarDocNode => Boolean(node) && typeof node === 'object',
  );
}

/** Document cho một lô đoạn (cắt từ `start` tới `end`); lô rỗng dùng document rỗng mặc định. */
export function grammarPageDoc(
  blocks: GrammarDocNode[],
  start: number,
  end: number,
): GrammarDoc {
  const slice = blocks.slice(start, end);
  if (!slice.length) return EMPTY_GRAMMAR_DOC;
  return { type: 'doc', content: slice };
}
