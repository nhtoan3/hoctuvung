import React, { useState, useRef } from 'react';
import * as XLSX from 'xlsx';
import { ParsedVocabRow } from '../types';
import { parseExcelFile, parseManualText, parseWordFile } from '../utils/importParsers';
import { detectRadicals, generatePinyin } from '../utils/chineseHelpers';
import { usePagination } from '../utils/usePagination';
import { TablePagination } from './TablePagination';
import { AppButton } from '../ui/AppButton';
import { Table, TableBody, TableCell, TableHead, TableRow } from '@mui/material';

interface ImportModalProps {
  isOpen: boolean;
  lessonName: string;
  onClose: () => void;
  onSaveRows: (rows: ParsedVocabRow[], mode: 'append' | 'replace') => void;
}

type ImportSourceTab = 'manual' | 'excel' | 'word';

export const ImportModal: React.FC<ImportModalProps> = ({
  isOpen,
  lessonName,
  onClose,
  onSaveRows,
}) => {
  const [sourceTab, setSourceTab] = useState<ImportSourceTab>('manual');
  const [manualText, setManualText] = useState('');
  const [quickHanzi, setQuickHanzi] = useState('');
  const [quickMeaning, setQuickMeaning] = useState('');
  const [previewRows, setPreviewRows] = useState<ParsedVocabRow[]>([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [saveMode, setSaveMode] = useState<'append' | 'replace'>('append');
  const {
    page,
    setPage,
    pageSize,
    setPageSize,
    pageStart,
    pageItems,
  } = usePagination(previewRows, { initialPageSize: 10 });

  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const wordInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const handleParseManual = () => {
    setErrorMsg('');
    const parsed = parseManualText(manualText);
    if (parsed.length === 0) {
      setErrorMsg('Không nhận diện được từ nào. Hãy nhập theo dạng: 有 - Có hoặc 有 | Có');
      return;
    }
    setPreviewRows((prev) => [...prev, ...parsed]);
    setManualText('');
  };

  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const h = quickHanzi.trim();
    const m = quickMeaning.trim();
    if (!h || !m) {
      setErrorMsg('Vui lòng nhập cả Chữ Hán và Nghĩa tiếng Việt.');
      return;
    }
    setPreviewRows((prev) => [
      ...prev,
      {
        hanzi: h,
        pinyin: generatePinyin(h),
        meaning: m,
        radicals: detectRadicals(h),
      },
    ]);
    setQuickHanzi('');
    setQuickMeaning('');
  };

  const handleFileUpload = async (file: File, type: 'excel' | 'word') => {
    setErrorMsg('');
    try {
      const parsed = type === 'excel' ? await parseExcelFile(file) : await parseWordFile(file);
      if (parsed.length === 0) {
        setErrorMsg(
          type === 'excel'
            ? 'Không tìm thấy dữ liệu hợp lệ trong file Excel. Đảm bảo có 2 cột: Chữ Hán | Nghĩa.'
            : 'Không tìm thấy dữ liệu hợp lệ trong file Word (.docx). Đảm bảo mỗi dòng có dạng "有 - Có" hoặc bảng 2 cột.'
        );
        return;
      }
      setPreviewRows((prev) => [...prev, ...parsed]);
    } catch (err) {
      setErrorMsg(`Lỗi đọc file: ${err instanceof Error ? err.message : 'Không xác định'}`);
    }
  };

  const handleDownloadSampleExcel = () => {
    const sampleData = [
      ['Chữ Hán', 'Nghĩa'],
      ['有', 'Có'],
      ['多少', 'Bao nhiêu'],
      ['家', 'Nhà, gia đình'],
    ];
    const ws = XLSX.utils.aoa_to_sheet(sampleData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'TuVung');
    XLSX.writeFile(wb, 'Mau_Tu_Vung.xlsx');
  };

  const updatePreviewRow = (idx: number, field: keyof ParsedVocabRow, val: string) => {
    setPreviewRows((prev) =>
      prev.map((r, i) => {
        if (i !== idx) return r;
        const updated = { ...r, [field]: val };
        if (field === 'hanzi') {
          updated.pinyin = generatePinyin(val);
          updated.radicals = detectRadicals(val);
        }
        return updated;
      })
    );
  };

  const removePreviewRow = (idx: number) => {
    setPreviewRows((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleConfirmSave = () => {
    // Also auto-parse manualText if user forgot to click "Phân tích"
    let finalRows = [...previewRows];
    if (sourceTab === 'manual' && manualText.trim()) {
      const extra = parseManualText(manualText);
      finalRows = [...finalRows, ...extra];
    }
    const valid = finalRows.filter((r) => r.hanzi.trim() && r.meaning.trim());
    if (valid.length === 0) {
      setErrorMsg('Chưa có từ vựng nào để lưu.');
      return;
    }
    onSaveRows(valid, saveMode);
    setPreviewRows([]);
    setManualText('');
    setErrorMsg('');
    onClose();
  };

  return (
    <div
      className="modal-backdrop open"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-dialog" role="dialog" aria-modal="true" style={{ maxWidth: 880 }}>
        <div className="modal-header">
          <div>
            <h2 style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}>
              ➕ Thêm / Import từ vựng vào "{lessonName}"
            </h2>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              Pinyin và Bộ thủ sẽ được tự động tạo từ Chữ Hán (có thể chỉnh sửa trước khi lưu)
            </p>
          </div>
          <button className="modal-close-btn" onClick={onClose} title="Đóng">
            ✕
          </button>
        </div>

        <div className="modal-body">
          <div className="import-tabs">
            <AppButton
              className={`btn ${sourceTab === 'manual' ? 'btn-primary' : ''}`}
              onClick={() => {
                setSourceTab('manual');
                setErrorMsg('');
              }}
            >
              ✍️ Nhập tay / Dán text
            </AppButton>
            <AppButton
              className={`btn ${sourceTab === 'excel' ? 'btn-primary' : ''}`}
              onClick={() => {
                setSourceTab('excel');
                setErrorMsg('');
              }}
            >
              📊 Import Excel (.xlsx, .csv)
            </AppButton>
            <AppButton
              className={`btn ${sourceTab === 'word' ? 'btn-primary' : ''}`}
              onClick={() => {
                setSourceTab('word');
                setErrorMsg('');
              }}
            >
              📄 Import Word (.docx)
            </AppButton>
          </div>

          {sourceTab === 'manual' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <form
                onSubmit={handleQuickAdd}
                style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}
              >
                <input
                  type="text"
                  className="search-input"
                  style={{ width: 150 }}
                  placeholder="Chữ Hán (vd: 有)"
                  value={quickHanzi}
                  onChange={(e) => setQuickHanzi(e.target.value)}
                />
                <input
                  type="text"
                  className="search-input"
                  style={{ flex: 1, minWidth: 180 }}
                  placeholder="Nghĩa tiếng Việt (vd: Có)"
                  value={quickMeaning}
                  onChange={(e) => setQuickMeaning(e.target.value)}
                />
                <AppButton type="submit" className="btn btn-primary">
                  + Thêm 1 từ
                </AppButton>
              </form>

              <div>
                <div
                  style={{
                    fontSize: '0.83rem',
                    color: 'var(--text-muted)',
                    marginBottom: 6,
                    fontWeight: 600,
                  }}
                >
                  Hoặc dán nhiều dòng (hỗ trợ: <code>有 - Có</code>, <code>有 | Có</code>,{' '}
                  <code>有 - yǒu - Có</code>):
                </div>
                <textarea
                  className="import-textarea"
                  placeholder={'有 - Có\n多少 - Bao nhiêu\n家 - Nhà, gia đình'}
                  value={manualText}
                  onChange={(e) => setManualText(e.target.value)}
                />
                <div style={{ marginTop: 8, display: 'flex', justifyContent: 'flex-end' }}>
                  <AppButton
                    type="button"
                    className="btn"
                    onClick={handleParseManual}
                    disabled={!manualText.trim()}
                  >
                    🔍 Phân tích danh sách bên trên
                  </AppButton>
                </div>
              </div>
            </div>
          )}

          {sourceTab === 'excel' && (
            <div>
              <div
                className={`dropzone ${dragOver ? 'dragover' : ''}`}
                onClick={() => excelInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const f = e.dataTransfer.files[0];
                  if (f) handleFileUpload(f, 'excel');
                }}
              >
                <div style={{ fontSize: '1.8rem', marginBottom: 6 }}>📊</div>
                <div style={{ fontWeight: 700, color: 'var(--primary)', marginBottom: 4 }}>
                  Kéo thả file Excel (.xlsx, .xls, .csv) vào đây hoặc bấm để chọn file
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  Định dạng cột: <strong>Chữ Hán | Nghĩa</strong> (ví dụ: <code>有 | Có</code>,{' '}
                  <code>多少 | Bao nhiêu</code>) hoặc 4 cột (Chữ Hán | Pinyin | Nghĩa | Bộ thủ)
                </div>
                <input
                  ref={excelInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFileUpload(f, 'excel');
                    e.target.value = '';
                  }}
                />
              </div>
              <div style={{ marginTop: 10, display: 'flex', justifyContent: 'flex-end' }}>
                <AppButton type="button" className="btn" onClick={handleDownloadSampleExcel}>
                  ⬇️ Tải file Excel mẫu (.xlsx)
                </AppButton>
              </div>
            </div>
          )}

          {sourceTab === 'word' && (
            <div
              className={`dropzone ${dragOver ? 'dragover' : ''}`}
              onClick={() => wordInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const f = e.dataTransfer.files[0];
                if (f) handleFileUpload(f, 'word');
              }}
            >
              <div style={{ fontSize: '1.8rem', marginBottom: 6 }}>📄</div>
              <div style={{ fontWeight: 700, color: 'var(--primary)', marginBottom: 4 }}>
                Kéo thả file Word (.docx) vào đây hoặc bấm để chọn file
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                Hỗ trợ từng dòng <code>有 - Có</code>, <code>多少 - Bao nhiêu</code> hoặc bảng 2
                cột trong Word
              </div>
              <input
                ref={wordInputRef}
                type="file"
                accept=".docx"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFileUpload(f, 'word');
                  e.target.value = '';
                }}
              />
            </div>
          )}

          {errorMsg && (
            <div
              style={{
                marginTop: 12,
                padding: '10px 14px',
                background: 'var(--red-bg)',
                color: 'var(--red-text)',
                border: '1px solid var(--red-border)',
                borderRadius: 8,
                fontSize: '0.86rem',
                fontWeight: 600,
              }}
            >
              ⚠️ {errorMsg}
            </div>
          )}

          {previewRows.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <strong style={{ fontSize: '0.9rem', color: 'var(--primary)' }}>
                  Xem trước danh sách ({previewRows.length} từ):
                </strong>
                <AppButton className="btn btn-danger" onClick={() => setPreviewRows([])}>
                  🗑️ Xóa danh sách tạm
                </AppButton>
              </div>

              <div className="preview-table-wrap">
                <Table>
                  <TableHead>
                    <TableRow>
                      <TableCell component="th" style={{ width: 42, textAlign: 'center' }}>#</TableCell>
                      <TableCell component="th" style={{ width: 110 }}>Chữ Hán</TableCell>
                      <TableCell component="th" style={{ width: 130 }}>Pinyin</TableCell>
                      <TableCell component="th">Nghĩa tiếng Việt</TableCell>
                      <TableCell component="th">Bộ thủ</TableCell>
                      <TableCell component="th" style={{ width: 52, textAlign: 'center' }}>Xóa</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {pageItems.map((row, idx) => {
                      const rowIndex = pageStart + idx;
                      return (
                        <TableRow key={rowIndex}>
                          <TableCell style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                            {rowIndex + 1}
                          </TableCell>
                          <TableCell>
                            <input
                              className="preview-input hanzi-font"
                              style={{ fontWeight: 700, fontSize: '1.05rem' }}
                              value={row.hanzi}
                              onChange={(e) => updatePreviewRow(rowIndex, 'hanzi', e.target.value)}
                            />
                          </TableCell>
                          <TableCell>
                            <input
                              className="preview-input"
                              style={{ fontStyle: 'italic' }}
                              value={row.pinyin}
                              onChange={(e) => updatePreviewRow(rowIndex, 'pinyin', e.target.value)}
                            />
                          </TableCell>
                          <TableCell>
                            <input
                              className="preview-input"
                              value={row.meaning}
                              onChange={(e) => updatePreviewRow(rowIndex, 'meaning', e.target.value)}
                            />
                          </TableCell>
                          <TableCell>
                            <input
                              className="preview-input"
                              value={row.radicals}
                              placeholder="vd: bộ nguyệt (月)"
                              onChange={(e) =>
                                updatePreviewRow(rowIndex, 'radicals', e.target.value)
                              }
                            />
                          </TableCell>
                          <TableCell style={{ textAlign: 'center' }}>
                            <button
                              className="row-delete-btn"
                              onClick={() => removePreviewRow(rowIndex)}
                              title="Xóa dòng"
                            >
                              ✕
                            </button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
              <TablePagination
                page={page}
                pageSize={pageSize}
                total={previewRows.length}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
                itemLabel="từ"
              />
            </div>
          )}

          <div
            style={{
              marginTop: 18,
              paddingTop: 14,
              borderTop: '1px solid var(--border)',
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', gap: 14, alignItems: 'center', fontSize: '0.86rem' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input
                  type="radio"
                  name="saveMode"
                  checked={saveMode === 'append'}
                  onChange={() => setSaveMode('append')}
                />
                Thêm nối tiếp vào bài
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input
                  type="radio"
                  name="saveMode"
                  checked={saveMode === 'replace'}
                  onChange={() => setSaveMode('replace')}
                />
                Thay thế toàn bộ bài
              </label>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <AppButton className="btn" onClick={onClose}>
                Hủy
              </AppButton>
              <AppButton className="btn btn-primary" onClick={handleConfirmSave}>
                💾 Lưu vào bài ({previewRows.length > 0 ? previewRows.length : 'từ văn bản'})
              </AppButton>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
