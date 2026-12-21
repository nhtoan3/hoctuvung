import { GrammarDoc, GrammarDocNode } from '../types';

/** Giới hạn độ dài JSON của document (ký tự), khớp backend/src/domain/grammarDoc.ts. */
export const MAX_GRAMMAR_DOC_CHARS = 100_000;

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
