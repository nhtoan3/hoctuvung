import React, { useCallback, useRef, useState } from 'react';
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
import { MAX_GRAMMAR_DOC_CHARS } from '../../utils/grammarDocText';
import { AppButton } from '../../ui/AppButton';
import { ConfirmModal } from '../ConfirmModal';

interface GrammarEditorProps {
  /** Document đang lưu; component chỉ đọc một lần lúc mount (đổi bài dùng `key`). */
  doc: GrammarDoc | undefined;
  /** Không phải chủ bài / đang ở màn đọc → chỉ xem, không có toolbar. */
  readOnly: boolean;
  /** Gọi khi người dùng bấm nút Lưu. */
  onChange: (next: GrammarDoc) => void;
  /** Gọi khi người dùng bấm Huỷ (sau khi đã xác nhận nếu có thay đổi chưa lưu). */
  onCancel?: () => void;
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
 * - Chủ bài: toolbar định dạng + nút Lưu thủ công (không tự động lưu);
 *   nội dung chỉ được gửi lên khi bấm nút Lưu.
 * - Khách/người không phải chủ: chỉ đọc (disabled), không toolbar.
 */
export const GrammarEditor: React.FC<GrammarEditorProps> = ({
  doc,
  readOnly,
  onChange,
  onCancel,
}) => {
  const initialRef = useRef<{ doc: GrammarDoc; html: string } | null>(null);
  if (!initialRef.current) {
    const initialDoc = pickInitialDoc(doc);
    initialRef.current = { doc: initialDoc, html: grammarDocToHtml(initialDoc) };
  }
  const initial = initialRef.current;

  const [textLength, setTextLength] = useState(() => countText(initial.doc.content));
  const [tooLarge, setTooLarge] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [editorError, setEditorError] = useState(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);

  /** Document hợp lệ mới nhất trong editor, chờ người dùng bấm Lưu. */
  const latestRef = useRef<GrammarDoc | null>(null);
  /** JSON của document cuối cùng đã đồng bộ với cha. */
  const committedRef = useRef(JSON.stringify(initial.doc));

  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  const handleSave = useCallback(() => {
    if (readOnlyRef.current) return;
    const next = latestRef.current;
    if (!next) return;
    const json = JSON.stringify(next);
    if (json.length > MAX_GRAMMAR_DOC_CHARS || json === committedRef.current) return;
    committedRef.current = json;
    latestRef.current = null;
    setDirty(false);
    setSavedNotice(true);
    onChangeRef.current(next);
  }, []);

  const handleCancelClick = useCallback(() => {
    if (dirty) {
      setConfirmCancelOpen(true);
      return;
    }
    onCancelRef.current?.();
  }, [dirty]);

  const handleConfirmCancel = useCallback(() => {
    setConfirmCancelOpen(false);
    onCancelRef.current?.();
  }, []);

  const isEmpty = textLength === 0;

  return (
    <>
    <section
      className={readOnly ? 'grammar-editor grammar-editor--readonly' : 'grammar-editor'}
      aria-label="Bài học ngữ pháp"
    >
      {!readOnly && (
        <p className="grammar-editor-hint">
          📝 Trình soạn thảo lý thuyết ngữ pháp — bấm nút Lưu để lưu nội dung (không tự động
          lưu).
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

              const json = JSON.stringify(next);
              const over = json.length > MAX_GRAMMAR_DOC_CHARS;
              setTooLarge(over);
              latestRef.current = next;
              setDirty(!over && json !== committedRef.current);
              setSavedNotice(false);
            }}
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
          <div className="grammar-editor-actions">
            {tooLarge && (
              <span className="grammar-editor-warning" role="alert">
                ⚠️ Nội dung quá lớn (tối đa{' '}
                {MAX_GRAMMAR_DOC_CHARS.toLocaleString('vi-VN')} ký tự) — chưa thể lưu, hãy xoá bớt
                nội dung.
              </span>
            )}
            {!tooLarge && savedNotice && (
              <span className="grammar-editor-saved" role="status">
                ✓ Đã lưu
              </span>
            )}
            {!tooLarge && !savedNotice && dirty && (
              <span className="grammar-editor-unsaved">Có thay đổi chưa lưu</span>
            )}
            {onCancel && (
              <AppButton
                className="btn grammar-editor-cancel"
                type="button"
                size="small"
                onClick={handleCancelClick}
              >
                Huỷ
              </AppButton>
            )}
            <AppButton
              className="btn btn-primary grammar-editor-save"
              type="button"
              size="small"
              onClick={handleSave}
              disabled={!dirty || tooLarge}
            >
              💾 Lưu
            </AppButton>
          </div>
        </div>
      )}
    </section>

    {confirmCancelOpen && (
      <ConfirmModal
        isOpen
        title="Bỏ thay đổi chưa lưu?"
        message="Nội dung bạn vừa sửa sẽ không được lưu."
        confirmLabel="Bỏ thay đổi"
        cancelLabel="Tiếp tục sửa"
        danger
        onConfirm={handleConfirmCancel}
        onCancel={() => setConfirmCancelOpen(false)}
      />
    )}
    </>
  );
};
