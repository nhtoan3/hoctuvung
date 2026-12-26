import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getTopDialogZIndex } from '../../ui/dialogStack';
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
import {
  DEFAULT_GRAMMAR_CHUNK_SIZE,
  MAX_GRAMMAR_DOC_CHARS,
  ZOOMED_GRAMMAR_CHUNK_SIZE,
  grammarDocBlocks,
  grammarPageDoc,
} from '../../utils/grammarDocText';
import { AppButton } from '../../ui/AppButton';
import { ConfirmModal } from '../ConfirmModal';
import { GrammarLoadMore } from './GrammarLoadMore';

interface GrammarEditorProps {
  /** Document đang lưu; component chỉ đọc một lần lúc mount (đổi bài dùng `key`). */
  doc: GrammarDoc | undefined;
  /** Không phải chủ bài / đang ở màn đọc → chỉ xem, không có toolbar. */
  readOnly: boolean;
  /** Gọi khi người dùng bấm nút Lưu. */
  onChange: (next: GrammarDoc) => void;
  /** Gọi khi người dùng bấm Huỷ (sau khi đã xác nhận nếu có thay đổi chưa lưu). */
  onCancel?: () => void;
  /** Báo trạng thái chưa lưu cho cha (dirty-guard khi đóng modal). */
  onDirtyChange?: (dirty: boolean) => void;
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

type GrammarEditorInstance = {
  getData: () => string;
  data: {
    processor: { toView: (html: string) => unknown };
    toModel: (view: unknown) => unknown;
  };
  model: {
    document: { getRoot: () => unknown };
    change: (
      callback: (writer: {
        insert: (item: unknown, position: unknown) => void;
        createPositionAt: (element: unknown, offset: number | string) => unknown;
      }) => void,
    ) => void;
  };
};

/** Nối HTML các đoạn mới vào cuối tài liệu CKEditor mà không remount (giữ con trỏ/nội dung đã sửa). */
function appendBlocksToEditor(editor: GrammarEditorInstance, chunkBlocks: GrammarDocNode[]): void {
  const html = grammarDocToHtml(grammarPageDoc(chunkBlocks, 0, chunkBlocks.length));
  editor.model.change((writer) => {
    const viewFragment = editor.data.processor.toView(html);
    const modelFragment = editor.data.toModel(viewFragment);
    const root = editor.model.document.getRoot();
    if (!root) return;
    writer.insert(modelFragment, writer.createPositionAt(root, 'end'));
  });
}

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
  onDirtyChange,
}) => {
  const initialRef = useRef<{
    doc: GrammarDoc;
    html: string;
    blocks: GrammarDocNode[];
    loadedCount: number;
  } | null>(null);
  if (!initialRef.current) {
    const initialDoc = pickInitialDoc(doc);
    const blocks = grammarDocBlocks(initialDoc);
    const loadedCount = Math.min(blocks.length, DEFAULT_GRAMMAR_CHUNK_SIZE);
    initialRef.current = {
      doc: initialDoc,
      blocks,
      loadedCount,
      html: grammarDocToHtml(grammarPageDoc(blocks, 0, loadedCount)),
    };
  }
  const initial = initialRef.current;

  const [textLength, setTextLength] = useState(() => countText(initial.doc.content));
  const [tooLarge, setTooLarge] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [editorError, setEditorError] = useState(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  /** Số đoạn đã nạp vào CKEditor (ban đầu 15; các lô sau nối thêm 15/20). */
  const [loadedCount, setLoadedCount] = useState(initial.loadedCount);
  const [totalBlocks, setTotalBlocks] = useState(initial.blocks.length);
  const [editorHtml, setEditorHtml] = useState(initial.html);
  const [editorSeq, setEditorSeq] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  /** Tăng sau mỗi lần CKEditor `onReady` để gắn lại listener cuộn khi remount (đổi zoom). */
  const [editorReadySeq, setEditorReadySeq] = useState(0);

  const chunkSize = zoomed ? ZOOMED_GRAMMAR_CHUNK_SIZE : DEFAULT_GRAMMAR_CHUNK_SIZE;
  const hasMore = totalBlocks > loadedCount;

  /** Instance CKEditor hiện tại (để đọc/chèn dữ liệu trước khi remount khi zoom). */
  const editorRef = useRef<GrammarEditorInstance | null>(null);
  /** Vùng soạn thảo contenteditable của CKEditor (để nghe scroll nội bộ). */
  const editableElRef = useRef<HTMLElement | null>(null);

  /** Document hợp lệ mới nhất trong editor, chờ người dùng bấm Lưu. */
  const latestRef = useRef<GrammarDoc | null>(null);
  /** JSON của document cuối cùng đã đồng bộ với cha. */
  const committedRef = useRef(JSON.stringify(initial.doc));
  /** Toàn bộ block của document (đã nạp + phần chưa nạp). */
  const blocksRef = useRef<GrammarDocNode[]>(initial.blocks);
  /** Phần đoạn chưa nạp vào CKEditor (sẽ nối thêm khi cuộn gần cuối). */
  const remainingRef = useRef<GrammarDocNode[]>(initial.blocks.slice(initial.loadedCount));
  const loadedCountRef = useRef(initial.loadedCount);
  /** Đang chèn chương trình lô đoạn mới → bỏ qua onChange do CKEditor bắn ra. */
  const insertingRef = useRef(false);

  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;

  // Cập nhật dirty khi thay đổi state dirty.
  useEffect(() => {
    onDirtyChangeRef.current?.(dirty);
  }, [dirty]);

  /** Ghép block của phần đã nạp (HTML editor) với phần chưa nạp thành toàn bộ document. */
  const applyEditorHtml = useCallback((html: string) => {
    const editorBlocks = grammarDocBlocks(htmlToGrammarDoc(html));
    const nextBlocks = [...editorBlocks, ...remainingRef.current];
    blocksRef.current = nextBlocks;
    loadedCountRef.current = editorBlocks.length;
    setLoadedCount(editorBlocks.length);
    setTotalBlocks(nextBlocks.length);

    setTextLength(countText(nextBlocks));
    const next: GrammarDoc = { type: 'doc', content: nextBlocks };
    const json = JSON.stringify(next);
    const over = json.length > MAX_GRAMMAR_DOC_CHARS;
    setTooLarge(over);
    latestRef.current = next;
    setDirty(!over && json !== committedRef.current);
    setSavedNotice(false);
  }, []);

  /** Nối lô đoạn kế tiếp (15/20) vào cuối CKEditor và cập nhật phần còn lại. */
  const appendNextChunk = useCallback(() => {
    if (readOnlyRef.current || insertingRef.current) return;
    const editor = editorRef.current;
    if (!editor) return;
    const chunk = remainingRef.current.slice(0, chunkSize);
    if (!chunk.length) return;

    insertingRef.current = true;
    try {
      appendBlocksToEditor(editor, chunk);
    } finally {
      insertingRef.current = false;
    }

    remainingRef.current = remainingRef.current.slice(chunk.length);
    const editorBlocks = grammarDocBlocks(htmlToGrammarDoc(editor.getData()));
    const nextBlocks = [...editorBlocks, ...remainingRef.current];
    blocksRef.current = nextBlocks;
    loadedCountRef.current = editorBlocks.length;
    setLoadedCount(editorBlocks.length);
    setTotalBlocks(nextBlocks.length);
  }, [chunkSize]);

  /** Bật/tắt phóng to toàn màn hình: giữ dữ liệu đã sửa, remount CKEditor với phần đã nạp. */
  const toggleZoom = useCallback(() => {
    if (readOnlyRef.current) return;
    const editor = editorRef.current;
    let loadedHtml = editorHtml;
    if (editor) {
      const editorBlocks = grammarDocBlocks(htmlToGrammarDoc(editor.getData()));
      blocksRef.current = [...editorBlocks, ...remainingRef.current];
      loadedCountRef.current = editorBlocks.length;
      setLoadedCount(editorBlocks.length);
      setTotalBlocks(blocksRef.current.length);
      loadedHtml = grammarDocToHtml(grammarPageDoc(editorBlocks, 0, editorBlocks.length));
    }
    // CKEditor sẽ remount: xoá instance/element cũ để listener cuộn không bám vào DOM đã gỡ.
    editorRef.current = null;
    editableElRef.current = null;
    setEditorHtml(loadedHtml);
    setEditorSeq((n) => n + 1);
    setZoomed((prev) => !prev);
  }, [editorHtml]);

  // Khoá cuộn nền khi phóng to toàn màn hình.
  useEffect(() => {
    if (!zoomed) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [zoomed]);

  // Esc để thoát toàn màn hình (bỏ qua khi ConfirmModal đang mở).
  useEffect(() => {
    if (!zoomed) return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !confirmCancelOpen) toggleZoom();
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [zoomed, confirmCancelOpen, toggleZoom]);

  // Cuộn trong vùng soạn thảo CKEditor (không phải scroll của trang) gần cuối → tự nối thêm lô đoạn.
  useEffect(() => {
    if (!hasMore || readOnly) return;
    const editable = editableElRef.current;
    if (!editable) return;
    const threshold = 160;
    const maybeLoadMore = () => {
      const distance = editable.scrollHeight - editable.scrollTop - editable.clientHeight;
      if (distance <= threshold) appendNextChunk();
    };
    maybeLoadMore();
    editable.addEventListener('scroll', maybeLoadMore, { passive: true });
    return () => editable.removeEventListener('scroll', maybeLoadMore);
  }, [hasMore, readOnly, zoomed, editorReadySeq, appendNextChunk]);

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

  const editorSection = (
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
            key={editorSeq}
            editor={ClassicEditor}
            data={editorHtml}
            config={EDITOR_CONFIG}
            disabled={readOnly}
            onReady={(editor) => {
              editorRef.current = editor as unknown as GrammarEditorInstance;
              const editable = editor.ui.view.editable?.element as HTMLElement | undefined;
              editableElRef.current = editable ?? null;
              editable?.setAttribute('aria-label', 'Nội dung ngữ pháp');
              setEditorReadySeq((n) => n + 1);
            }}
            onChange={(_event, editor) => {
              if (readOnlyRef.current || insertingRef.current) return;
              applyEditorHtml(editor.getData());
            }}
            onError={(error) => {
              console.error('CKEditor error:', error);
              setEditorError(true);
            }}
          />
        </div>
      )}

      <div className="grammar-editor-pagination">
        <GrammarLoadMore
          shown={loadedCount}
          total={totalBlocks}
          chunkSize={chunkSize}
          hasMore={hasMore}
          onLoadMore={appendNextChunk}
          zoomed={zoomed}
          onToggleZoom={readOnly ? undefined : toggleZoom}
        />
      </div>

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
  );

  return (
    <>
      {zoomed ? (
        createPortal(
          <div
            className="grammar-fullscreen grammar-fullscreen--editor"
            style={{ zIndex: getTopDialogZIndex() + 5 }}
            role="dialog"
            aria-modal="true"
            aria-label="Soạn thảo ngữ pháp toàn màn hình"
          >
            <div className="grammar-fullscreen-inner">
              <div className="grammar-fullscreen-head">
                <span className="grammar-fullscreen-title">📝 Soạn bài ngữ pháp</span>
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
              {editorSection}
            </div>
          </div>,
          document.body,
        )
      ) : (
        editorSection
      )}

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
