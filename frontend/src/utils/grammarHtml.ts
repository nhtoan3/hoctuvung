import {
  EMPTY_GRAMMAR_DOC,
  GrammarDoc,
  GrammarDocNode,
  GrammarMark,
  GrammarMarkType,
} from '../types';

/** Thứ tự mark cố định khi sinh HTML / so sánh (ổn định JSON để autosave không lưu thừa). */
const MARK_ORDER: readonly GrammarMarkType[] = ['bold', 'italic', 'underline', 'strike', 'code'];

const MARK_TAGS: Record<GrammarMarkType, string> = {
  bold: 'strong',
  italic: 'em',
  underline: 'u',
  strike: 's',
  code: 'code',
};

const TAG_TO_MARK: Record<string, GrammarMarkType> = {
  STRONG: 'bold',
  B: 'bold',
  EM: 'italic',
  I: 'italic',
  U: 'underline',
  INS: 'underline',
  S: 'strike',
  STRIKE: 'strike',
  DEL: 'strike',
  CODE: 'code',
};

/** Thẻ bị bỏ hẳn (cùng nội dung bên trong) khi đọc HTML — chống XSS và bỏ media/form. */
const BLOCKED_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'IFRAME',
  'FRAME',
  'FRAMESET',
  'OBJECT',
  'EMBED',
  'APPLET',
  'SVG',
  'MATH',
  'TEMPLATE',
  'NOSCRIPT',
  'LINK',
  'META',
  'TITLE',
  'BASE',
  'IMG',
  'PICTURE',
  'VIDEO',
  'AUDIO',
  'SOURCE',
  'TRACK',
  'CANVAS',
  'FORM',
  'INPUT',
  'BUTTON',
  'TEXTAREA',
  'SELECT',
  'OPTION',
  'OPTGROUP',
  'PROGRESS',
  'METER',
  'DIALOG',
]);

/** Thẻ khối chỉ dùng để bọc nội dung → đệ quy thành các block con. */
const CONTAINER_BLOCK_TAGS = new Set([
  'DIV',
  'SECTION',
  'ARTICLE',
  'HEADER',
  'FOOTER',
  'MAIN',
  'ASIDE',
  'NAV',
  'FIGURE',
  'FIGCAPTION',
  'TABLE',
  'THEAD',
  'TBODY',
  'TFOOT',
  'TR',
  'TD',
  'TH',
  'CAPTION',
  'COLGROUP',
  'DL',
  'DT',
  'DD',
  'ADDRESS',
  'DETAILS',
  'SUMMARY',
  'CENTER',
]);

const HEADING_LEVELS: Record<string, 1 | 2 | 3> = {
  H1: 1,
  H2: 2,
  H3: 3,
  H4: 3,
  H5: 3,
  H6: 3,
};

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;
/** Giới hạn đệ quy khi đọc HTML lạ (backend vẫn clamp sâu hơn ở MAX_GRAMMAR_DEPTH = 20). */
const MAX_HTML_DEPTH = 50;

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function normalizeMarks(marks: GrammarMark[] | undefined): GrammarMarkType[] {
  if (!Array.isArray(marks)) return [];
  const set = new Set<GrammarMarkType>();
  for (const mark of marks) {
    if (!mark || typeof mark !== 'object') continue;
    if (MARK_ORDER.includes(mark.type)) set.add(mark.type);
  }
  return MARK_ORDER.filter((type) => set.has(type));
}

function normalizeHeadingLevel(level: unknown): 1 | 2 | 3 {
  return level === 2 ? 2 : level === 3 ? 3 : 1;
}

function renderInline(nodes: GrammarDocNode[] | undefined): string {
  if (!Array.isArray(nodes)) return '';
  let html = '';
  for (const node of nodes) {
    if (!node || typeof node !== 'object') continue;
    if (node.type === 'text') {
      let inner = escapeHtml(typeof node.text === 'string' ? node.text : '');
      const marks = normalizeMarks(node.marks);
      for (let i = marks.length - 1; i >= 0; i -= 1) {
        const tag = MARK_TAGS[marks[i]];
        inner = `<${tag}>${inner}</${tag}>`;
      }
      html += inner;
    } else if (node.type === 'hardBreak') {
      html += '<br>';
    } else if (node.content) {
      // Node inline lạ: giữ phần chữ bên trong.
      html += renderInline(node.content);
    }
  }
  return html;
}

function isInlineNode(node: GrammarDocNode): boolean {
  return node.type === 'text' || node.type === 'hardBreak';
}

function renderListItem(item: GrammarDocNode): string {
  const children = Array.isArray(item.content) ? item.content : [];
  if (children.length === 1 && children[0]?.type === 'paragraph') {
    return `<li>${renderInline(children[0].content)}</li>`;
  }
  if (children.length > 0 && children.every(isInlineNode)) {
    return `<li>${renderInline(children)}</li>`;
  }
  return `<li>${renderBlocks(children)}</li>`;
}

function renderList(node: GrammarDocNode, tag: 'ul' | 'ol'): string {
  const items = (Array.isArray(node.content) ? node.content : []).filter(
    (child) => child && child.type === 'listItem',
  );
  return `<${tag}>${items.map(renderListItem).join('')}</${tag}>`;
}

function collectCodeText(nodes: GrammarDocNode[] | undefined): string {
  if (!Array.isArray(nodes)) return '';
  let text = '';
  for (const node of nodes) {
    if (!node || typeof node !== 'object') continue;
    if (node.type === 'text') text += typeof node.text === 'string' ? node.text : '';
    else if (node.type === 'hardBreak') text += '\n';
    else if (node.content) text += collectCodeText(node.content);
  }
  return text;
}

function renderBlock(node: GrammarDocNode): string {
  switch (node.type) {
    case 'paragraph':
      return `<p>${renderInline(node.content)}</p>`;
    case 'heading': {
      const level = normalizeHeadingLevel(node.attrs?.level);
      return `<h${level}>${renderInline(node.content)}</h${level}>`;
    }
    case 'bulletList':
      return renderList(node, 'ul');
    case 'orderedList':
      return renderList(node, 'ol');
    case 'blockquote':
      return `<blockquote>${renderBlocks(node.content)}</blockquote>`;
    case 'codeBlock':
      return `<pre><code>${escapeHtml(collectCodeText(node.content))}</code></pre>`;
    case 'horizontalRule':
      return '<hr>';
    case 'listItem':
      return renderListItem(node);
    default:
      return renderBlocks(node.content);
  }
}

function renderBlocks(nodes: GrammarDocNode[] | undefined): string {
  if (!Array.isArray(nodes)) return '';
  let html = '';
  let inlineBuffer: GrammarDocNode[] = [];

  const flushInline = () => {
    if (!inlineBuffer.length) return;
    html += `<p>${renderInline(inlineBuffer)}</p>`;
    inlineBuffer = [];
  };

  for (const node of nodes) {
    if (!node || typeof node !== 'object') continue;
    if (isInlineNode(node)) {
      inlineBuffer.push(node);
      continue;
    }
    flushInline();
    if (node.type === 'doc') html += renderBlocks(node.content);
    else html += renderBlock(node);
  }
  flushInline();
  return html;
}

/**
 * Chuyển document ngữ pháp (`GrammarDoc`) sang HTML an toàn để nạp vào CKEditor.
 * Chỉ sinh thẻ trong whitelist, text được escape, không có attribute lạ.
 */
export function grammarDocToHtml(doc: GrammarDoc | undefined): string {
  if (!doc || doc.type !== 'doc' || !Array.isArray(doc.content)) return '<p></p>';
  return renderBlocks(doc.content);
}

function addMark(marks: ReadonlySet<GrammarMarkType>, mark: GrammarMarkType): Set<GrammarMarkType> {
  const next = new Set(marks);
  next.add(mark);
  return next;
}

function toGrammarMarks(marks: ReadonlySet<GrammarMarkType>): GrammarMark[] | undefined {
  const list = MARK_ORDER.filter((type) => marks.has(type));
  return list.length ? list.map((type) => ({ type })) : undefined;
}

function sameMarks(a: GrammarMark[] | undefined, b: GrammarMark[] | undefined): boolean {
  const left = a ?? [];
  const right = b ?? [];
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    if (left[i].type !== right[i].type) return false;
  }
  return true;
}

function appendText(
  out: GrammarDocNode[],
  raw: string,
  marks: ReadonlySet<GrammarMarkType>,
): void {
  if (!raw) return;
  const text = raw.replace(/\u00a0/g, ' ');
  if (!text) return;
  const grammarMarks = toGrammarMarks(marks);
  const last = out[out.length - 1];
  if (last && last.type === 'text' && sameMarks(last.marks, grammarMarks)) {
    last.text = (last.text ?? '') + text;
    return;
  }
  const node: GrammarDocNode = { type: 'text', text };
  if (grammarMarks) node.marks = grammarMarks;
  out.push(node);
}

function collectInlineChildren(
  parent: Node,
  marks: ReadonlySet<GrammarMarkType>,
  out: GrammarDocNode[],
  depth: number,
): void {
  if (depth > MAX_HTML_DEPTH) return;
  for (const child of Array.from(parent.childNodes)) {
    if (child.nodeType === TEXT_NODE) {
      appendText(out, child.nodeValue ?? '', marks);
    } else if (child.nodeType === ELEMENT_NODE) {
      collectInlineElement(child as Element, marks, out, depth + 1);
    }
  }
}

function collectInlineElement(
  el: Element,
  marks: ReadonlySet<GrammarMarkType>,
  out: GrammarDocNode[],
  depth: number,
): void {
  if (depth > MAX_HTML_DEPTH) return;
  const tag = el.tagName.toUpperCase();
  if (BLOCKED_TAGS.has(tag)) return;
  if (tag === 'BR') {
    if (el.getAttribute('data-cke-filler') === 'true') return;
    out.push({ type: 'hardBreak' });
    return;
  }
  const mark = TAG_TO_MARK[tag];
  const nextMarks = mark ? addMark(marks, mark) : marks;
  collectInlineChildren(el, nextMarks, out, depth + 1);
}

/** Bỏ text rỗng; coi nội dung chỉ toàn khoảng trắng là paragraph rỗng. */
function finalizeInline(nodes: GrammarDocNode[]): GrammarDocNode[] | undefined {
  const cleaned = nodes.filter(
    (node) => node.type !== 'text' || (typeof node.text === 'string' && node.text.length > 0),
  );
  if (!cleaned.length) return undefined;
  const onlyWhitespace = cleaned.every(
    (node) => node.type === 'text' && (node.text ?? '').trim() === '',
  );
  return onlyWhitespace ? undefined : cleaned;
}

function convertParagraph(el: Element, marks: ReadonlySet<GrammarMarkType>, depth: number): GrammarDocNode {
  const inline: GrammarDocNode[] = [];
  collectInlineChildren(el, marks, inline, depth);
  const content = finalizeInline(inline);
  const node: GrammarDocNode = { type: 'paragraph' };
  if (content) node.content = content;
  return node;
}

function convertHeading(
  el: Element,
  level: 1 | 2 | 3,
  marks: ReadonlySet<GrammarMarkType>,
  depth: number,
): GrammarDocNode {
  const inline: GrammarDocNode[] = [];
  collectInlineChildren(el, marks, inline, depth);
  const content = finalizeInline(inline);
  const node: GrammarDocNode = { type: 'heading', attrs: { level } };
  if (content) node.content = content;
  return node;
}

function convertListItem(
  li: Element,
  marks: ReadonlySet<GrammarMarkType>,
  depth: number,
): GrammarDocNode {
  const content = convertBlocksFromParent(li, marks, depth);
  return {
    type: 'listItem',
    content: content.length ? content : [{ type: 'paragraph' }],
  };
}

function convertList(
  el: Element,
  ordered: boolean,
  marks: ReadonlySet<GrammarMarkType>,
  depth: number,
): GrammarDocNode[] {
  const items: GrammarDocNode[] = [];
  for (const child of Array.from(el.children)) {
    if (child.tagName.toUpperCase() !== 'LI') continue;
    items.push(convertListItem(child, marks, depth));
  }
  if (!items.length) return [];
  return [{ type: ordered ? 'orderedList' : 'bulletList', content: items }];
}

function extractPreText(node: Node): string {
  let text = '';
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === TEXT_NODE) {
      text += child.nodeValue ?? '';
    } else if (child.nodeType === ELEMENT_NODE) {
      const el = child as Element;
      const tag = el.tagName.toUpperCase();
      if (BLOCKED_TAGS.has(tag)) continue;
      if (tag === 'BR') {
        text += '\n';
        continue;
      }
      text += extractPreText(el);
    }
  }
  return text;
}

function convertCodeBlock(pre: Element): GrammarDocNode {
  const text = extractPreText(pre).replace(/\u00a0/g, ' ');
  const node: GrammarDocNode = { type: 'codeBlock' };
  if (text) node.content = [{ type: 'text', text }];
  return node;
}

function convertBlocksFromParent(
  parent: Node,
  marks: ReadonlySet<GrammarMarkType>,
  depth: number,
): GrammarDocNode[] {
  if (depth > MAX_HTML_DEPTH) return [];
  const blocks: GrammarDocNode[] = [];
  let inline: GrammarDocNode[] = [];

  const flushInline = () => {
    if (!inline.length) return;
    const content = finalizeInline(inline);
    inline = [];
    if (content) blocks.push({ type: 'paragraph', content });
  };

  for (const child of Array.from(parent.childNodes)) {
    if (child.nodeType === TEXT_NODE) {
      const value = child.nodeValue ?? '';
      // Khoảng trắng định dạng giữa các block không tạo paragraph rỗng.
      if (!value.trim() && !inline.length) continue;
      appendText(inline, value, marks);
      continue;
    }
    if (child.nodeType !== ELEMENT_NODE) continue;

    const el = child as Element;
    const tag = el.tagName.toUpperCase();
    if (BLOCKED_TAGS.has(tag)) continue;

    if (tag === 'BR') {
      if (el.getAttribute('data-cke-filler') === 'true') continue;
      inline.push({ type: 'hardBreak' });
      continue;
    }

    if (tag === 'P') {
      flushInline();
      blocks.push(convertParagraph(el, marks, depth + 1));
      continue;
    }

    const headingLevel = HEADING_LEVELS[tag];
    if (headingLevel) {
      flushInline();
      blocks.push(convertHeading(el, headingLevel, marks, depth + 1));
      continue;
    }

    if (tag === 'UL' || tag === 'OL') {
      flushInline();
      blocks.push(...convertList(el, tag === 'OL', marks, depth + 1));
      continue;
    }

    if (tag === 'BLOCKQUOTE') {
      flushInline();
      const content = convertBlocksFromParent(el, marks, depth + 1);
      const node: GrammarDocNode = { type: 'blockquote' };
      if (content.length) node.content = content;
      blocks.push(node);
      continue;
    }

    if (tag === 'PRE') {
      flushInline();
      blocks.push(convertCodeBlock(el));
      continue;
    }

    if (tag === 'HR') {
      flushInline();
      blocks.push({ type: 'horizontalRule' });
      continue;
    }

    if (tag === 'LI') {
      flushInline();
      blocks.push(convertListItem(el, marks, depth + 1));
      continue;
    }

    if (CONTAINER_BLOCK_TAGS.has(tag)) {
      flushInline();
      blocks.push(...convertBlocksFromParent(el, marks, depth + 1));
      continue;
    }

    // Inline element (kể cả a/span/font/...): giữ chữ, bỏ thẻ lạ.
    collectInlineElement(el, marks, inline, depth + 1);
  }

  flushInline();
  return blocks;
}

/**
 * Đọc HTML do CKEditor sinh ra (hoặc HTML đã qua parser) thành `GrammarDoc` an toàn.
 * Chỉ map các thẻ trong whitelist; thẻ lạ được unwrap (giữ chữ) hoặc bỏ hẳn (script/media/form).
 */
export function htmlToGrammarDoc(html: string): GrammarDoc {
  if (typeof DOMParser === 'undefined') {
    return { type: 'doc', content: [{ type: 'paragraph' }] };
  }
  const parser = new DOMParser();
  const document = parser.parseFromString(typeof html === 'string' ? html : '', 'text/html');
  const content = convertBlocksFromParent(document.body, new Set(), 0);
  if (!content.length) {
    return { type: 'doc', content: [{ ...(EMPTY_GRAMMAR_DOC.content[0] as GrammarDocNode) }] };
  }
  return { type: 'doc', content };
}
