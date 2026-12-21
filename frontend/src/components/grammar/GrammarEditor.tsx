import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  DEFAULT_GRAMMAR_PAGE_SIZE,
  MAX_GRAMMAR_DOC_CHARS,
  ZOOMED_GRAMMAR_PAGE_SIZE,
  grammarDocBlocks,
  grammarPageDoc,
  grammarPageInfo,
} from '../../utils/grammarDocText';
import { AppButton } from '../../ui/AppButton';
import { ConfirmModal } from '../ConfirmModal';
import { GrammarPagination } from './GrammarPagination';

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
  const initialRef = useRef<{
    doc: GrammarDoc;
    html: string;
    blocks: GrammarDocNode[];
    sliceCount: number;
  } | null>(null);
  if (!initialRef.current) {
    const initialDoc = pickInitialDoc(doc);
    const blocks = grammarDocBlocks(initialDoc);
    const info = grammarPageInfo(blocks.length, 1, DEFAULT_GRAMMAR_PAGE_SIZE);
    initialRef.current = {
      doc: initialDoc,
      blocks,
      sliceCount: info.end - info.start,
      html: grammarDocToHtml(grammarPageDoc(blocks, info.start, info.end)),
    };
  }
  const initial = initialRef.current;

  const [textLength, setTextLength] = useState(() => countText(initial.doc.content));
  const [tooLarge, setTooLarge] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [editorError, setEditorError] = useState(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  /** Trang nội dung đang sửa (đơn vị: block cấp cao nhất của document). */
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_GRAMMAR_PAGE_SIZE);
  const [totalBlocks, setTotalBlocks] = useState(initial.blocks.length);
  const [editorHtml, setEditorHtml] = useState(initial.html);
  const [editorSeq, setEditorSeq] = useState(0);
  const [zoomed, setZoomed] = useState(false);

  /** Instance CKEditor hiện tại (để đọc dữ liệu mới nhất trước khi remount đổi trang/zoom). */
  const editorRef = useRef<{ getData: () => string } | null>(null);

  /** Document hợp lệ mới nhất trong editor, chờ người dùng bấm Lưu. */
  const latestRef = useRef<GrammarDoc | null>(null);
  /** JSON của document cuối cùng đã đồng bộ với cha. */
  const committedRef = useRef(JSON.stringify(initial.doc));
  /** Toàn bộ block của document (ghép thay đổi của từng trang). */
  const blocksRef = useRef<GrammarDocNode[]>(initial.blocks);
  /** Số block đang nạp trong CKEditor cho trang hiện tại. */
  const pageBlockCountRef = useRef(initial.sliceCount);
  const pageRef = useRef(1);
  const pageSizeRef = useRef(DEFAULT_GRAMMAR_PAGE_SIZE);

  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  /** Nạp một trang từ `blocksRef` vào CKEditor (remount qua `editorSeq`). */
  const loadPage = useCallback((nextPage: number, nextSize: number) => {
    const blocks = blocksRef.current;
    const info = grammarPageInfo(blocks.length, nextPage, nextSize);
    pageBlockCountRef.current = info.end - info.start;
    pageRef.current = info.currentPage;
    pageSizeRef.current = nextSize;
    setPage(info.currentPage);
    setPageSize(nextSize);
    setTotalBlocks(blocks.length);
    setEditorHtml(grammarDocToHtml(grammarPageDoc(blocks, info.start, info.end)));
    setEditorSeq((n) => n + 1);
  }, []);

  /** Ghép block của trang hiện tại (HTML editor) vào toàn bộ document trong `blocksRef`. */
  const applyPageHtml = useCallback((html: string): GrammarDocNode[] => {
    const pageBlocks = grammarDocBlocks(htmlToGrammarDoc(html));
    const blocks = blocksRef.current;
    const info = grammarPageInfo(blocks.length, pageRef.current, pageSizeRef.current);
    const replaceCount = pageBlockCountRef.current;
    const nextBlocks = [
      ...blocks.slice(0, info.start),
      ...pageBlocks,
      ...blocks.slice(info.start + replaceCount),
    ];
    blocksRef.current = nextBlocks;
    pageBlockCountRef.current = pageBlocks.length;
    setTotalBlocks(nextBlocks.length);

    setTextLength(countText(nextBlocks));
    const next: GrammarDoc = { type: 'doc', content: nextBlocks };
    const json = JSON.stringify(next);
    const over = json.length > MAX_GRAMMAR_DOC_CHARS;
    setTooLarge(over);
    latestRef.current = next;
    setDirty(!over && json !== committedRef.current);
    setSavedNotice(false);
    return nextBlocks;
  }, []);

  /** Bật/tắt phóng to trang: lưu dữ liệu trang hiện tại rồi nạp lại trang 1 với cỡ 15/20 đoạn. */
  const toggleZoom = useCallback(() => {
    if (readOnlyRef.current) return;
    const editor = editorRef.current;
    if (editor) applyPageHtml(editor.getData());
    const nextZoomed = !zoomed;
    loadPage(1, nextZoomed ? ZOOMED_GRAMMAR_PAGE_SIZE : DEFAULT_GRAMMAR_PAGE_SIZE);
    setZoomed(nextZoomed);
  }, [zoomed, applyPageHtml, loadPage]);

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
              editorRef.current = editor;
              const editable = editor.ui.view.editable?.element;
              editable?.setAttribute('aria-label', 'Nội dung ngữ pháp');
            }}
            onChange={(_event, editor) => {
              if (readOnlyRef.current) return;
              const nextBlocks = applyPageHtml(editor.getData());

              // Xoá bớt đoạn làm trang hiện tại vượt quá trang cuối → nạp trang cuối hợp lệ.
              if (pageSizeRef.current > 0) {
                const nextInfo = grammarPageInfo(
                  nextBlocks.length,
                  pageRef.current,
                  pageSizeRef.current,
                );
                if (nextInfo.currentPage !== pageRef.current) {
                  loadPage(nextInfo.currentPage, pageSizeRef.current);
                }
              }
            }}
            onError={(error) => {
              console.error('CKEditor error:', error);
              setEditorError(true);
            }}
          />
        </div>
      )}

      <div className="grammar-editor-pagination">
        <GrammarPagination
          page={page}
          totalPages={grammarPageInfo(totalBlocks, page, pageSize).totalPages}
          onPageChange={(next) => loadPage(next, pageSizeRef.current)}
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
