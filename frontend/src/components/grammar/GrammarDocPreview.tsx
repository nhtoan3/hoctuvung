import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getTopDialogZIndex } from '../../ui/dialogStack';
import { GrammarDoc, GrammarDocNode, GrammarMarkType } from '../../types';
import {
  DEFAULT_GRAMMAR_CHUNK_SIZE,
  ZOOMED_GRAMMAR_CHUNK_SIZE,
  grammarDocBlocks,
} from '../../utils/grammarDocText';
import { AppButton } from '../../ui/AppButton';
import { GrammarLoadMore } from './GrammarLoadMore';

/** Thứ tự mark cố định, khớp `MARK_ORDER` trong `utils/grammarHtml.ts`. */
const MARK_ORDER: readonly GrammarMarkType[] = ['bold', 'italic', 'underline', 'strike', 'code'];

const MARK_TAGS: Record<GrammarMarkType, 'strong' | 'em' | 'u' | 's' | 'code'> = {
  bold: 'strong',
  italic: 'em',
  underline: 'u',
  strike: 's',
  code: 'code',
};

function normalizeMarks(marks: GrammarDocNode['marks']): GrammarMarkType[] {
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

function isInlineNode(node: GrammarDocNode): boolean {
  return node.type === 'text' || node.type === 'hardBreak';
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

function renderInline(nodes: GrammarDocNode[] | undefined, keyPrefix: string): React.ReactNode[] {
  if (!Array.isArray(nodes)) return [];
  return nodes
    .filter((node) => node && typeof node === 'object')
    .map((node, idx) => {
      const key = `${keyPrefix}-${idx}`;
      if (node.type === 'text') {
        let inner: React.ReactNode = typeof node.text === 'string' ? node.text : '';
        const marks = normalizeMarks(node.marks);
        for (let i = marks.length - 1; i >= 0; i -= 1) {
          const Tag = MARK_TAGS[marks[i]];
          inner = <Tag>{inner}</Tag>;
        }
        return <React.Fragment key={key}>{inner}</React.Fragment>;
      }
      if (node.type === 'hardBreak') return <br key={key} />;
      if (node.content) return <React.Fragment key={key}>{renderInline(node.content, key)}</React.Fragment>;
      return null;
    });
}

function renderListItem(item: GrammarDocNode, key: string): React.ReactNode {
  const children = Array.isArray(item.content) ? item.content : [];
  let body: React.ReactNode;
  if (children.length === 1 && children[0]?.type === 'paragraph') {
    body = renderInline(children[0].content, key);
  } else if (children.length > 0 && children.every(isInlineNode)) {
    body = renderInline(children, key);
  } else {
    body = renderBlocks(children, key);
  }
  return <li key={key}>{body}</li>;
}

function renderList(node: GrammarDocNode, key: string, tag: 'ul' | 'ol'): React.ReactNode {
  const items = (Array.isArray(node.content) ? node.content : []).filter(
    (child) => child && child.type === 'listItem',
  );
  const children = items.map((item, idx) => renderListItem(item, `${key}-i${idx}`));
  return tag === 'ul' ? <ul key={key}>{children}</ul> : <ol key={key}>{children}</ol>;
}

function renderBlock(node: GrammarDocNode, key: string): React.ReactNode {
  switch (node.type) {
    case 'paragraph':
      return <p key={key}>{renderInline(node.content, key)}</p>;
    case 'heading': {
      const level = normalizeHeadingLevel(node.attrs?.level);
      const content = renderInline(node.content, key);
      if (level === 2) return <h2 key={key}>{content}</h2>;
      if (level === 3) return <h3 key={key}>{content}</h3>;
      return <h1 key={key}>{content}</h1>;
    }
    case 'bulletList':
      return renderList(node, key, 'ul');
    case 'orderedList':
      return renderList(node, key, 'ol');
    case 'blockquote':
      return <blockquote key={key}>{renderBlocks(node.content, key)}</blockquote>;
    case 'codeBlock':
      return (
        <pre key={key}>
          <code>{collectCodeText(node.content)}</code>
        </pre>
      );
    case 'horizontalRule':
      return <hr key={key} />;
    case 'listItem':
      return renderListItem(node, key);
    default:
      return <React.Fragment key={key}>{renderBlocks(node.content, key)}</React.Fragment>;
  }
}

function renderBlocks(nodes: GrammarDocNode[] | undefined, keyPrefix: string): React.ReactNode[] {
  if (!Array.isArray(nodes)) return [];
  const out: React.ReactNode[] = [];
  let inlineBuffer: GrammarDocNode[] = [];
  const flushInline = () => {
    if (!inlineBuffer.length) return;
    const key = `${keyPrefix}-p${out.length}`;
    out.push(<p key={key}>{renderInline(inlineBuffer, key)}</p>);
    inlineBuffer = [];
  };
  nodes.forEach((node, idx) => {
    if (!node || typeof node !== 'object') return;
    if (isInlineNode(node)) {
      inlineBuffer.push(node);
      return;
    }
    flushInline();
    out.push(renderBlock(node, `${keyPrefix}-${idx}`));
  });
  flushInline();
  return out;
}

interface GrammarDocPreviewProps {
  doc: GrammarDoc | undefined;
}

/**
 * Preview read-only cho bài Ngữ pháp: render document JSON whitelist thành React element
 * (không dùng `dangerouslySetInnerHTML`, không cần tải CKEditor).
 */
export const GrammarDocPreview: React.FC<GrammarDocPreviewProps> = ({ doc }) => {
  const blocks = useMemo(() => grammarDocBlocks(doc), [doc]);
  const [zoomed, setZoomed] = useState(false);
  const chunkSize = zoomed ? ZOOMED_GRAMMAR_CHUNK_SIZE : DEFAULT_GRAMMAR_CHUNK_SIZE;
  const [visibleCount, setVisibleCount] = useState(() =>
    Math.min(blocks.length, DEFAULT_GRAMMAR_CHUNK_SIZE),
  );
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);

  // Đổi bài hoặc đổi phóng to → tải lại lô đầu tiên (15 thường / 20 khi phóng to).
  useEffect(() => {
    setVisibleCount(
      Math.min(blocks.length, zoomed ? ZOOMED_GRAMMAR_CHUNK_SIZE : DEFAULT_GRAMMAR_CHUNK_SIZE),
    );
  }, [blocks, zoomed]);

  const shown = Math.min(visibleCount, blocks.length);
  const hasMore = shown < blocks.length;

  // Cuộn trong khung preview (không phải scroll của trang) gần cuối → tự tải thêm một lô đoạn.
  useEffect(() => {
    if (!hasMore) return;
    const target = sentinelRef.current;
    const root = previewRef.current;
    if (!target || !root || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setVisibleCount((current) => Math.min(blocks.length, current + chunkSize));
      },
      { root, rootMargin: '160px 0px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMore, zoomed, chunkSize, blocks.length, shown]);

  // Khoá cuộn nền khi mở toàn màn hình.
  useEffect(() => {
    if (!zoomed) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [zoomed]);

  // Esc để thoát toàn màn hình.
  useEffect(() => {
    if (!zoomed) return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoomed(false);
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [zoomed]);

  if (!doc || doc.type !== 'doc' || !Array.isArray(doc.content)) return null;

  const toggleZoom = () => setZoomed((v) => !v);
  const loadMore = () => {
    setVisibleCount((current) => Math.min(blocks.length, current + chunkSize));
  };

  const content = (
    <>
      <div ref={previewRef} className="grammar-doc-preview" aria-label="Nội dung ngữ pháp">
        {renderBlocks(blocks.slice(0, shown), `g-${visibleCount}-${chunkSize}`)}
        <div ref={sentinelRef} className="grammar-load-sentinel" aria-hidden="true" />
      </div>
      <GrammarLoadMore
        shown={shown}
        total={blocks.length}
        chunkSize={chunkSize}
        hasMore={hasMore}
        onLoadMore={loadMore}
        zoomed={zoomed}
        onToggleZoom={toggleZoom}
      />
    </>
  );

  if (!zoomed) {
    return <div className="grammar-doc-preview-wrap">{content}</div>;
  }

  return (
    <div className="grammar-doc-preview-wrap">
      {createPortal(
        <div
          className="grammar-fullscreen"
          style={{ zIndex: getTopDialogZIndex() + 5 }}
          role="dialog"
          aria-modal="true"
          aria-label="Nội dung ngữ pháp toàn màn hình"
        >
          <div className="grammar-fullscreen-inner">
            <div className="grammar-fullscreen-head">
              <span className="grammar-fullscreen-title">📝 Nội dung ngữ pháp</span>
              <AppButton
                className="btn grammar-fullscreen-collapse"
                type="button"
                size="small"
                onClick={toggleZoom}
                title="Thoát toàn màn hình"
              >
                ⤡ Thu nhỏ
              </AppButton>
            </div>
            {content}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
};
