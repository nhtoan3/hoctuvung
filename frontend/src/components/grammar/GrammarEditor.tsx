import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CKEditor } from '@ckeditor/ckeditor5-react';
import {
  BlockQuote,
  Bold,
  ClassicEditor,
  Code,
  CodeBlock,
  Essentials,
  Heading,
  HorizontalLine,
  Italic,
  List,
  Paragraph,
  Strikethrough,
  Underline,
  type EditorConfig,
} from 'ckeditor5';
import 'ckeditor5/ckeditor5.css';
import viTranslations from 'ckeditor5/translations/vi.js';
import { EMPTY_GRAMMAR_DOC, GrammarDoc, GrammarDocNode } from '../../types';
import { grammarDocToHtml, htmlToGrammarDoc } from '../../utils/grammarHtml';

/** Giới hạn độ dài JSON của document (ký tự), khớp backend/src/domain/grammarDoc.ts. */
export const MAX_GRAMMAR_DOC_CHARS = 100_000;
/** Thời gian gom thay đổi trước khi lưu tự động (ms). */
const AUTOSAVE_DELAY_MS = 600;

interface GrammarEditorProps {
  /** Document đang lưu; component chỉ đọc một lần lúc mount (đổi bài dùng `key`). */
  doc: GrammarDoc | undefined;
  /** Không phải chủ bài / đang ở màn đọc → chỉ xem, không có toolbar. */
  readOnly: boolean;
  /** Gọi khi nội dung cần lưu (sau debounce hoặc khi blur/rời bài). */
  onChange: (next: GrammarDoc) => void;
}

/**
 * Cấu hình CKEditor 5 ClassicEditor — chỉ bật các định dạng nằm trong whitelist
 * `GrammarDoc` (không link/ảnh/bảng/màu/font). Bản mã nguồn mở dùng license GPL.
 */
const EDITOR_CONFIG: EditorConfig = {
  licenseKey: 'GPL',
  language: 'vi',
  translations: viTranslations,
  plugins: [
    Essentials,
    Paragraph,
    Heading,
    Bold,
    Italic,
    Underline,
    Strikethrough,
    Code,
    List,
    BlockQuote,
    CodeBlock,
    HorizontalLine,
  ],
  toolbar: {
    items: [
      'undo',
      'redo',
      '|',
      'bold',
      'italic',
      'underline',
      'strikethrough',
      '|',
      'heading',
      '|',
      'bulletedList',
      'numberedList',
      '|',
      'blockQuote',
      'codeBlock',
      'horizontalLine',
    ],
    shouldNotGroupWhenFull: true,
  },
  heading: {
    options: [
      { model: 'paragraph', title: 'Đoạn văn', class: 'ck-heading_paragraph' },
      { model: 'heading1', view: 'h1', title: 'Tiêu đề cấp 1', class: 'ck-heading_heading1' },
      { model: 'heading2', view: 'h2', title: 'Tiêu đề cấp 2', class: 'ck-heading_heading2' },
      { model: 'heading3', view: 'h3', title: 'Tiêu đề cấp 3', class: 'ck-heading_heading3' },
    ],
  },
  codeBlock: {
    languages: [{ language: 'plaintext', label: 'Văn bản thuần', class: '' }],
  },
};

function pickInitialDoc(doc: GrammarDoc | undefined): GrammarDoc {
  if (doc && doc.type === 'doc' && Array.isArray(doc.content)) return doc;
  return EMPTY_GRAMMAR_DOC;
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

function countText(nodes: GrammarDocNode[] | undefined): number {
  if (!Array.isArray(nodes)) return 0;
  let total = 0;
  for (const node of nodes) {
    if (node.type === 'text') total += (node.text ?? '').length;
    if (node.content) total += countText(node.content);
  }
  return total;
}

/**
 * Trình soạn thảo lý thuyết ngữ pháp kiểu Word (CKEditor 5 ClassicEditor).
 *
 * - Dữ liệu lưu vẫn là document JSON `GrammarDoc` (không lưu HTML thô) → an toàn XSS;
 *   frontend chuyển HTML ↔ JSON qua `grammarHtml.ts`, server vẫn là lớp whitelist/clamp cuối.
 * - Chủ bài: toolbar định dạng + tự động lưu sau 600ms (không có nút Lưu),
 *   flush ngay khi rời ô (blur) hoặc rời bài (unmount).
 * - Khách/người không phải chủ: chỉ đọc (disabled), không toolbar.
 */
export const GrammarEditor: React.FC<GrammarEditorProps> = ({ doc, readOnly, onChange }) => {
  const initialRef = useRef<{ doc: GrammarDoc; html: string } | null>(null);
  if (!initialRef.current) {
    const initialDoc = pickInitialDoc(doc);
    initialRef.current = { doc: initialDoc, html: grammarDocToHtml(initialDoc) };
  }
  const initial = initialRef.current;

  const [textLength, setTextLength] = useState(() => countText(initial.doc.content));
  const [tooLarge, setTooLarge] = useState(false);
  const [editorError, setEditorError] = useState(false);

  const timerRef = useRef<number | null>(null);
  /** Document chờ lưu; null khi không có thay đổi chưa lưu. */
  const pendingRef = useRef<GrammarDoc | null>(null);
  /** JSON của document cuối cùng đã đồng bộ với cha. */
  const committedRef = useRef(JSON.stringify(initial.doc));

  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const flushRef = useRef<() => void>(() => {});

  const flush = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const pending = pendingRef.current;
    pendingRef.current = null;
    if (readOnlyRef.current || !pending) return;
    const json = JSON.stringify(pending);
    if (json === committedRef.current) return;
    if (json.length > MAX_GRAMMAR_DOC_CHARS) return;
    committedRef.current = json;
    onChangeRef.current(pending);
  }, []);
  flushRef.current = flush;

  // Rời bài khi còn thay đổi chưa kịp lưu: flush lần cuối.
  useEffect(() => () => flushRef.current(), []);

  const isEmpty = textLength === 0;

  return (
    <section
      className={readOnly ? 'grammar-editor grammar-editor--readonly' : 'grammar-editor'}
      aria-label="Bài học ngữ pháp"
    >
      {!readOnly && (
        <p className="grammar-editor-hint">
          📝 Trình soạn thảo lý thuyết ngữ pháp — nội dung tự động lưu sau khi bạn ngừng gõ
          (không cần bấm Lưu).
        </p>
      )}

      {readOnly && isEmpty ? (
        <div className="grammar-editor-empty">Bài ngữ pháp chưa có nội dung.</div>
      ) : (
        <div className="grammar-editor-shell">
          <CKEditor
            editor={ClassicEditor}
            data={initial.html}
            config={EDITOR_CONFIG}
            disabled={readOnly}
            onReady={(editor) => {
              const editable = editor.ui.view.editable?.element;
              editable?.setAttribute('aria-label', 'Nội dung ngữ pháp');
            }}
            onChange={(_event, editor) => {
              if (readOnlyRef.current) return;
              const next = htmlToGrammarDoc(editor.getData());
              setTextLength(countText(next.content));

              const over = JSON.stringify(next).length > MAX_GRAMMAR_DOC_CHARS;
              setTooLarge(over);
              if (over) {
                // Vượt giới hạn: dừng autosave, giữ nội dung trong editor để user xoá bớt.
                pendingRef.current = null;
                if (timerRef.current !== null) {
                  window.clearTimeout(timerRef.current);
                  timerRef.current = null;
                }
                return;
              }

              pendingRef.current = next;
              if (timerRef.current !== null) window.clearTimeout(timerRef.current);
              timerRef.current = window.setTimeout(() => {
                timerRef.current = null;
                flushRef.current();
              }, AUTOSAVE_DELAY_MS);
            }}
            onBlur={() => flushRef.current()}
            onError={(error) => {
              console.error('CKEditor error:', error);
              setEditorError(true);
            }}
          />
        </div>
      )}

      {editorError && (
        <div className="grammar-editor-warning" role="alert">
          ⚠️ Không tải được trình soạn thảo. Hãy tải lại trang để thử lại.
        </div>
      )}

      {!readOnly && (
        <div className="grammar-editor-meta">
          <span>{textLength.toLocaleString('vi-VN')} ký tự</span>
          {tooLarge && (
            <span className="grammar-editor-warning" role="alert">
              ⚠️ Nội dung quá lớn (tối đa{' '}
              {MAX_GRAMMAR_DOC_CHARS.toLocaleString('vi-VN')} ký tự) — chưa tự lưu, hãy xoá bớt
              nội dung.
            </span>
          )}
        </div>
      )}
    </section>
  );
};
