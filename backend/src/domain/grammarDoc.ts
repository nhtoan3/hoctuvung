import { ApiError } from '../errors.js';
import type {
  GrammarDoc,
  GrammarDocNode,
  GrammarMark,
  GrammarMarkType,
  GrammarNodeType,
} from '../types.js';

/**
 * Document ngữ pháp (GrammarDoc JSON; frontend CKEditor 5 chuyển HTML ↔ JSON) — chuẩn hoá an toàn ở server.
 *
 * Nguyên tắc:
 * - Không bao giờ render/nhận HTML thô: chỉ giữ node/mark trong whitelist.
 * - Node/mark lạ: bỏ mark, unwrap node (giữ children) — không ném lỗi.
 * - Quá giới hạn (độ sâu / số node / độ dài JSON): cắt bớt, vẫn lưu.
 * - Chỉ trả 400 khi payload gốc không phải object.
 */

/** Độ dài tối đa của `JSON.stringify(doc)` sau chuẩn hoá. */
export const MAX_GRAMMAR_DOC_CHARS = 100_000;
/** Số node tối đa trong document. */
export const MAX_GRAMMAR_NODES = 5_000;
/** Độ sâu lồng tối đa của document. */
export const MAX_GRAMMAR_DEPTH = 20;

const NODE_TYPES: ReadonlySet<string> = new Set<GrammarNodeType>([
  'doc',
  'paragraph',
  'text',
  'heading',
  'bulletList',
  'orderedList',
  'listItem',
  'blockquote',
  'codeBlock',
  'horizontalRule',
  'hardBreak',
]);

const MARK_TYPES: ReadonlySet<string> = new Set<GrammarMarkType>([
  'bold',
  'italic',
  'underline',
  'strike',
  'code',
]);

/** Node không có content con (tránh gắn content rác vào). */
const LEAF_NODE_TYPES: ReadonlySet<string> = new Set<GrammarNodeType>([
  'text',
  'hardBreak',
  'horizontalRule',
]);

/** Document ngữ pháp rỗng: một đoạn văn trống. */
export const EMPTY_GRAMMAR_DOC: GrammarDoc = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};

/** Tạo document rỗng mới (tránh chia sẻ object giữa các bài). */
export function emptyGrammarDoc(): GrammarDoc {
  return { type: 'doc', content: [{ type: 'paragraph' }] };
}

interface Budget {
  nodes: number;
}

function sanitizeMarks(raw: unknown): GrammarMark[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const marks: GrammarMark[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const type = (item as Record<string, unknown>).type;
    if (typeof type !== 'string' || !MARK_TYPES.has(type) || seen.has(type)) continue;
    seen.add(type);
    marks.push({ type: type as GrammarMarkType });
  }
  return marks.length ? marks : undefined;
}

function sanitizeHeadingLevel(raw: unknown): 1 | 2 | 3 {
  const level = Number(raw);
  if (level === 2) return 2;
  if (level === 3) return 3;
  return 1;
}

/**
 * Chuẩn hoá một node, trả về **mảng** vì node lạ bị unwrap thành các con của nó.
 */
function sanitizeNode(raw: unknown, depth: number, budget: Budget): GrammarDocNode[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
  if (depth > MAX_GRAMMAR_DEPTH) return [];

  const source = raw as Record<string, unknown>;
  const type = typeof source.type === 'string' ? source.type : '';

  // Node lạ: bỏ vỏ, giữ children.
  if (!NODE_TYPES.has(type)) {
    return sanitizeChildren(source.content, depth + 1, budget);
  }

  if (budget.nodes >= MAX_GRAMMAR_NODES) return [];
  budget.nodes += 1;

  if (type === 'text') {
    const text = typeof source.text === 'string' ? source.text : '';
    if (!text) return [];
    const node: GrammarDocNode = { type: 'text', text };
    const marks = sanitizeMarks(source.marks);
    if (marks) node.marks = marks;
    return [node];
  }

  const node: GrammarDocNode = { type: type as GrammarNodeType };

  if (type === 'heading') {
    node.attrs = { level: sanitizeHeadingLevel((source.attrs as Record<string, unknown> | undefined)?.level) };
  }

  if (!LEAF_NODE_TYPES.has(type)) {
    const children = sanitizeChildren(source.content, depth + 1, budget);
    if (children.length) node.content = children;
  }

  return [node];
}

function sanitizeChildren(raw: unknown, depth: number, budget: Budget): GrammarDocNode[] {
  if (!Array.isArray(raw)) return [];
  const out: GrammarDocNode[] = [];
  for (const item of raw) {
    if (budget.nodes >= MAX_GRAMMAR_NODES) break;
    out.push(...sanitizeNode(item, depth, budget));
  }
  return out;
}

function collectTextNodes(nodes: GrammarDocNode[], out: GrammarDocNode[]): void {
  for (const node of nodes) {
    if (node.type === 'text') out.push(node);
    if (node.content) collectTextNodes(node.content, out);
  }
}

/** Bỏ text node rỗng (document không cần `text: ''`). */
function pruneEmptyText(nodes: GrammarDocNode[]): GrammarDocNode[] {
  const out: GrammarDocNode[] = [];
  for (const node of nodes) {
    if (node.type === 'text' && !node.text) continue;
    if (node.content) {
      const children = pruneEmptyText(node.content);
      if (children.length) node.content = children;
      else delete node.content;
    }
    out.push(node);
  }
  return out;
}

function cloneWithTextBudget(doc: GrammarDoc, budget: number): GrammarDoc {
  const clone = JSON.parse(JSON.stringify(doc)) as GrammarDoc;
  const textNodes: GrammarDocNode[] = [];
  collectTextNodes(clone.content, textNodes);
  let used = 0;
  for (const node of textNodes) {
    const text = node.text ?? '';
    const allowed = Math.max(0, Math.min(text.length, budget - used));
    node.text = text.slice(0, allowed);
    used += allowed;
  }
  clone.content = pruneEmptyText(clone.content);
  return clone;
}

/** Cắt bớt text cho tới khi `JSON.stringify(doc)` vừa giới hạn. */
function limitDocChars(doc: GrammarDoc): GrammarDoc {
  if (JSON.stringify(doc).length <= MAX_GRAMMAR_DOC_CHARS) return doc;

  const textNodes: GrammarDocNode[] = [];
  collectTextNodes(doc.content, textNodes);
  const total = textNodes.reduce((sum, node) => sum + (node.text?.length ?? 0), 0);

  // Tìm ngân sách ký tự lớn nhất mà document vẫn vừa giới hạn.
  let lo = 0;
  let hi = total;
  let best = 0;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const candidate = cloneWithTextBudget(doc, mid);
    if (JSON.stringify(candidate).length <= MAX_GRAMMAR_DOC_CHARS) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  let limited = cloneWithTextBudget(doc, best);

  // Vẫn vượt (nhiều node rỗng): bỏ dần block cuối cùng.
  while (limited.content.length > 1 && JSON.stringify(limited).length > MAX_GRAMMAR_DOC_CHARS) {
    limited = { type: 'doc', content: limited.content.slice(0, -1) };
  }

  if (JSON.stringify(limited).length > MAX_GRAMMAR_DOC_CHARS) return emptyGrammarDoc();
  return limited;
}

/**
 * Chuẩn hoá document ngữ pháp nhận từ client.
 * Ném `ApiError(400)` chỉ khi payload gốc không phải object.
 */
export function normalizeGrammarDoc(raw: unknown): GrammarDoc {
  if (raw === undefined || raw === null) return emptyGrammarDoc();
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError(400, 'Nội dung ngữ pháp không hợp lệ.');
  }

  const source = raw as Record<string, unknown>;
  const budget: Budget = { nodes: 0 };
  // Node gốc luôn là `doc`; nếu client gửi doc bọc trong `doc` thì vẫn lấy content.
  const content = sanitizeChildren(source.content, 1, budget);
  const doc: GrammarDoc = { type: 'doc', content: pruneEmptyText(content) };

  if (!doc.content.length) return emptyGrammarDoc();
  return limitDocChars(doc);
}

/** Đọc document đã lưu trong DB; dữ liệu hỏng thì trả document rỗng (không ném lỗi). */
export function normalizeStoredGrammarDoc(raw: unknown): GrammarDoc {
  try {
    return normalizeGrammarDoc(raw);
  } catch {
    return emptyGrammarDoc();
  }
}

/** Trích văn bản thuần từ document: mỗi block một dòng. */
export function grammarDocToText(doc: GrammarDoc): string {
  const parts: string[] = [];

  const walk = (nodes: GrammarDocNode[]): void => {
    for (const node of nodes) {
      switch (node.type) {
        case 'text':
          parts.push(node.text ?? '');
          break;
        case 'hardBreak':
          parts.push('\n');
          break;
        case 'horizontalRule':
          parts.push('\n');
          break;
        default: {
          if (node.content) walk(node.content);
          parts.push('\n');
        }
      }
    }
  };

  walk(doc.content);
  return parts.join('').replace(/\n{3,}/g, '\n\n').trim();
}
