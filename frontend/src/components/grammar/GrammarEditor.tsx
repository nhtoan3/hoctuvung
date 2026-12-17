import React, { useCallback, useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { AppButton } from '../../ui/AppButton';
import { EMPTY_GRAMMAR_DOC, GrammarDoc, GrammarDocNode } from '../../types';

/** Giới hạn độ dài JSON của document (ký tự), khớp backend/src/grammarDoc.ts. */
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
 * Trình soạn thảo lý thuyết ngữ pháp kiểu Word (TipTap/ProseMirror).
 *
 * - Chỉ lưu document JSON (không render HTML thô) → an toàn XSS; dán từ Word bị
 *   schema TipTap lọc tự động (bỏ bảng, ảnh, link, màu, font).
 * - Chủ bài: toolbar định dạng + tự động lưu sau 600ms (không có nút Lưu),
 *   flush ngay khi rời ô (blur) hoặc rời bài (unmount).
 * - Khách/người không phải chủ: chỉ đọc, không toolbar.
 */
export const GrammarEditor: React.FC<GrammarEditorProps> = ({ doc, readOnly, onChange }) => {
  const initialDocRef = useRef<GrammarDoc>(pickInitialDoc(doc));

  const [textLength, setTextLength] = useState(() => countText(initialDocRef.current.content));
  const [tooLarge, setTooLarge] = useState(false);

  const timerRef = useRef<number | null>(null);
  /** Document chờ lưu; null khi không có thay đổi chưa lưu. */
  const pendingRef = useRef<GrammarDoc | null>(null);
  /** JSON của document cuối cùng đã đồng bộ với cha. */
  const committedRef = useRef(JSON.stringify(initialDocRef.current));

  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const flushRef = useRef<() => void>(() => {});

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        // Link và bảng/ảnh nằm ngoài phạm vi whitelist → tắt hẳn.
        link: false,
      }),
    ],
    content: initialDocRef.current,
    editable: !readOnly,
    // Toolbar cần cập nhật trạng thái active theo transaction.
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: {
        class: 'grammar-editor-surface',
        'aria-label': 'Nội dung ngữ pháp',
      },
    },
    onBlur: () => flushRef.current(),
    onUpdate: ({ editor: ed }) => {
      if (readOnlyRef.current) return;
      const next = ed.getJSON() as unknown as GrammarDoc;
      setTextLength(ed.getText({ blockSeparator: '\n' }).length);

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
    },
  });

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

  // Đổi chế độ chỉ đọc khi cùng một editor được giữ lại.
  useEffect(() => {
    if (editor) editor.setEditable(!readOnly);
  }, [editor, readOnly]);

  const disableEdit = readOnly;

  const isEmpty = textLength === 0;

  return (
    <section className="grammar-editor" aria-label="Bài học ngữ pháp">
      {!readOnly && (
        <>
          <p className="grammar-editor-hint">
            📝 Trình soạn thảo lý thuyết ngữ pháp — nội dung tự động lưu sau khi bạn ngừng gõ
            (không cần bấm Lưu).
          </p>
          <div className="grammar-editor-toolbar" role="toolbar" aria-label="Định dạng nội dung">
            <AppButton
              type="button"
              size="small"
              disabled={disableEdit || !editor.can().undo()}
              onClick={() => editor.chain().focus().undo().run()}
              title="Hoàn tác"
            >
              ↶
            </AppButton>
            <AppButton
              type="button"
              size="small"
              disabled={disableEdit || !editor.can().redo()}
              onClick={() => editor.chain().focus().redo().run()}
              title="Làm lại"
            >
              ↷
            </AppButton>
            <span className="grammar-editor-sep" aria-hidden="true" />
            <AppButton
              type="button"
              size="small"
              className={editor.isActive('bold') ? 'btn active' : 'btn'}
              onClick={() => editor.chain().focus().toggleBold().run()}
              title="Đậm"
            >
              <b>B</b>
            </AppButton>
            <AppButton
              type="button"
              size="small"
              className={editor.isActive('italic') ? 'btn active' : 'btn'}
              onClick={() => editor.chain().focus().toggleItalic().run()}
              title="Nghiêng"
            >
              <i>I</i>
            </AppButton>
            <AppButton
              type="button"
              size="small"
              className={editor.isActive('underline') ? 'btn active' : 'btn'}
              onClick={() => editor.chain().focus().toggleUnderline().run()}
              title="Gạch chân"
            >
              <u>U</u>
            </AppButton>
            <AppButton
              type="button"
              size="small"
              className={editor.isActive('strike') ? 'btn active' : 'btn'}
              onClick={() => editor.chain().focus().toggleStrike().run()}
              title="Gạch ngang"
            >
              <s>S</s>
            </AppButton>
            <span className="grammar-editor-sep" aria-hidden="true" />
            {([1, 2, 3] as const).map((level) => (
              <AppButton
                key={level}
                type="button"
                size="small"
                className={editor.isActive('heading', { level }) ? 'btn active' : 'btn'}
                onClick={() => editor.chain().focus().toggleHeading({ level }).run()}
                title={`Tiêu đề cấp ${level}`}
              >
                H{level}
              </AppButton>
            ))}
            <span className="grammar-editor-sep" aria-hidden="true" />
            <AppButton
              type="button"
              size="small"
              className={editor.isActive('bulletList') ? 'btn active' : 'btn'}
              onClick={() => editor.chain().focus().toggleBulletList().run()}
              title="Danh sách không thứ tự"
            >
              • Danh sách
            </AppButton>
            <AppButton
              type="button"
              size="small"
              className={editor.isActive('orderedList') ? 'btn active' : 'btn'}
              onClick={() => editor.chain().focus().toggleOrderedList().run()}
              title="Danh sách có thứ tự"
            >
              1. Danh sách
            </AppButton>
            <span className="grammar-editor-sep" aria-hidden="true" />
            <AppButton
              type="button"
              size="small"
              className={editor.isActive('blockquote') ? 'btn active' : 'btn'}
              onClick={() => editor.chain().focus().toggleBlockquote().run()}
              title="Trích dẫn"
            >
              ❝ Trích dẫn
            </AppButton>
            <AppButton
              type="button"
              size="small"
              className={editor.isActive('codeBlock') ? 'btn active' : 'btn'}
              onClick={() => editor.chain().focus().toggleCodeBlock().run()}
              title="Khối mã"
            >
              {'</>'} Khối mã
            </AppButton>
            <AppButton
              type="button"
              size="small"
              className="btn"
              onClick={() => editor.chain().focus().setHorizontalRule().run()}
              title="Đường kẻ ngang"
            >
              — Đường kẻ
            </AppButton>
          </div>
        </>
      )}

      {readOnly && isEmpty ? (
        <div className="grammar-editor-empty">Bài ngữ pháp chưa có nội dung.</div>
      ) : (
        <EditorContent editor={editor} />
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
