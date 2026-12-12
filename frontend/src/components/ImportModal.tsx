import React, { useState, useRef } from 'react';
import * as XLSX from 'xlsx';
import { ParsedVocabRow, VocabAnalysisResult } from '../types';
import { parseExcelFile, parseManualText, parseWordFile } from '../utils/importParsers';
import { analyzeVocabWords, VOCAB_ANALYZE_BATCH_SIZE } from '../utils/apiClient';
import { detectRadicals, generatePinyin } from '../utils/chineseHelpers';
import { usePagination } from '../utils/usePagination';
import { TablePagination } from './TablePagination';
import { AppButton } from '../ui/AppButton';
import { AppDialog } from '../ui/AppDialog';
import { AppTextField } from '../ui/AppTextField';
import { Table, TableBody, TableCell, TableHead, TableRow } from '@mui/material';

interface ImportModalProps {
  isOpen: boolean;
  lessonName: string;
  onClose: () => void;
  onSaveRows: (rows: ParsedVocabRow[], mode: 'append' | 'replace') => void;
}

type ImportSourceTab = 'manual' | 'excel' | 'word';

/** Ô nhập gọn bên trong bảng xem trước. */
const cellInputSx = {
  '& .MuiOutlinedInput-input': { padding: '4px 8px', fontSize: '0.86rem' },
  '& .MuiOutlinedInput-notchedOutline': { borderRadius: '4px' },
};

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
  const [aiAnalyzing, setAiAnalyzing] = useState(false);
  const [aiMsg, setAiMsg] = useState('');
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

  /**
   * Phân tích lại toàn bộ preview bằng AI: pinyin đúng theo nghĩa và bộ thủ
   * chỉ lấy từ thư viện hệ thống (server hậu kiểm). Chia batch theo giới hạn
   * máy chủ, dedupe từ trùng; batch lỗi không làm mất các batch đã thành công
   * và dữ liệu local hiện tại vẫn được giữ khi AI trả rỗng/thất bại.
   */
  const handleAiAnalyze = async () => {
    if (aiAnalyzing || previewRows.length === 0) return;
    setErrorMsg('');
    setAiMsg('');

    const keyOf = (row: ParsedVocabRow) => `${row.hanzi.trim()}\n${row.meaning.trim()}`;

    // Còn văn bản chưa bấm Phân tích thì parse nối vào preview trước (như nút Lưu vẫn làm).
    let baseRows = previewRows;
    if (sourceTab === 'manual' && manualText.trim()) {
      const extra = parseManualText(manualText);
      if (extra.length > 0) {
        baseRows = [...previewRows, ...extra];
        setPreviewRows(baseRows);
        setManualText('');
      }
    }

    // Snapshot giá trị lúc gửi đi: khi chờ AI, dòng nào user tự sửa pinyin/bộ thủ
    // (hoặc hanzi/nghĩa làm lệch khóa) thì khi hợp nhất sẽ không bị ghi đè.
    const snapshotByKey = new Map<string, { pinyin: string; radicals: string }>();
    for (const row of baseRows) {
      const key = keyOf(row);
      if (!snapshotByKey.has(key)) {
        snapshotByKey.set(key, { pinyin: row.pinyin, radicals: row.radicals });
      }
    }

    const uniqueWords: { hanzi: string; meaning: string }[] = [];
    const seen = new Set<string>();
    for (const row of baseRows) {
      const hanzi = row.hanzi.trim();
      if (!hanzi) continue;
      const key = keyOf(row);
      if (seen.has(key)) continue;
      seen.add(key);
      uniqueWords.push({ hanzi, meaning: row.meaning.trim() });
    }
    if (uniqueWords.length === 0) {
      setErrorMsg('Chưa có từ vựng nào để phân tích.');
      return;
    }

    setAiAnalyzing(true);
    const byKey = new Map<string, VocabAnalysisResult>();
    let usedModel = '';
    let doneCount = 0;
    let failedBatches = 0;
    let firstError: Error | null = null;
    try {
      for (let start = 0; start < uniqueWords.length; start += VOCAB_ANALYZE_BATCH_SIZE) {
        const batch = uniqueWords.slice(start, start + VOCAB_ANALYZE_BATCH_SIZE);
        try {
          const { results, model } = await analyzeVocabWords(batch);
          if (model) usedModel = model;
          batch.forEach((word, idx) => {
            const result = results[idx];
            if (result) byKey.set(`${word.hanzi}\n${word.meaning}`, result);
          });
        } catch (err) {
          failedBatches += 1;
          if (!firstError) {
            firstError = err instanceof Error ? err : new Error('Không xác định');
          }
        }
        doneCount += batch.length;
        setAiMsg(`Đang phân tích bằng AI… đã xong ${doneCount}/${uniqueWords.length} từ`);
      }

      if (byKey.size > 0) {
        setPreviewRows((prev) =>
          prev.map((row) => {
            const result = byKey.get(keyOf(row));
            if (!result) return row;
            const snapshot = snapshotByKey.get(keyOf(row));
            return {
              ...row,
              pinyin:
                result.pinyin.trim() && (!snapshot || row.pinyin === snapshot.pinyin)
                  ? result.pinyin
                  : row.pinyin,
              radicals:
                result.radicals.trim() && (!snapshot || row.radicals === snapshot.radicals)
                  ? result.radicals
                  : row.radicals,
            };
          })
        );
      }

      if (byKey.size === 0 && firstError) {
        setErrorMsg(firstError.message);
        setAiMsg('');
      } else if (failedBatches > 0) {
        setAiMsg(
          `🤖 Đã phân tích bằng AI${usedModel ? ` (${usedModel})` : ''} cho ${byKey.size} từ. Một số từ chưa phân tích được — có thể thử lại.`
        );
        if (firstError) setErrorMsg(firstError.message);
      } else {
        setAiMsg(
          `🤖 Đã phân tích bằng AI${usedModel ? ` (${usedModel})` : ''} cho ${uniqueWords.length} từ.`
        );
      }
    } finally {
      setAiAnalyzing(false);
    }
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
    <AppDialog open onClose={onClose} width={880} role="dialog">
      <div className="modal-header">
        <div>
          <h2 style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}>
            ➕ Thêm từ vào "{lessonName}"
          </h2>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            Pinyin và Bộ thủ được tự động tạo từ Chữ Hán; bấm 🤖 AI phân tích pinyin + bộ thủ
            trên danh sách xem trước để AI phân tích lại theo nghĩa và thư viện bộ thủ hệ
            thống (có thể chỉnh sửa trước khi lưu)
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
            ✍️ Nhập tay
          </AppButton>
          <AppButton
            className={`btn ${sourceTab === 'excel' ? 'btn-primary' : ''}`}
            onClick={() => {
              setSourceTab('excel');
              setErrorMsg('');
            }}
          >
            📊 Excel
          </AppButton>
          <AppButton
            className={`btn ${sourceTab === 'word' ? 'btn-primary' : ''}`}
            onClick={() => {
              setSourceTab('word');
              setErrorMsg('');
            }}
          >
            📄 Word
          </AppButton>
        </div>

        {sourceTab === 'manual' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <form
              onSubmit={handleQuickAdd}
              style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}
            >
              <AppTextField
                type="text"
                sx={{ width: 150 }}
                placeholder="Chữ Hán (vd: 有)"
                value={quickHanzi}
                onChange={(e) => setQuickHanzi(e.target.value)}
              />
              <AppTextField
                type="text"
                sx={{ flex: 1, minWidth: 180 }}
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
              <AppTextField
                fullWidth
                multiline
                minRows={5}
                placeholder={'有 - Có\n多少 - Bao nhiêu\n家 - Nhà, gia đình'}
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                sx={{ '& .MuiOutlinedInput-input': { padding: '10px 12px', lineHeight: 1.6 } }}
              />
              <div style={{ marginTop: 8, display: 'flex', justifyContent: 'flex-end' }}>
                <AppButton
                  type="button"
                  className="btn"
                  onClick={handleParseManual}
                  disabled={!manualText.trim()}
                >
                  🔍 Phân tích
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
                ⬇️ File mẫu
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
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <AppButton
                  type="button"
                  className="btn btn-primary"
                  onClick={handleAiAnalyze}
                  disabled={aiAnalyzing || previewRows.length === 0}
                >
                  {aiAnalyzing ? '⏳ Đang phân tích…' : '🤖 AI phân tích pinyin + bộ thủ'}
                </AppButton>
                <AppButton
                  className="btn btn-danger"
                  onClick={() => setPreviewRows([])}
                  disabled={aiAnalyzing}
                >
                  🗑️ Xóa tạm
                </AppButton>
              </div>
            </div>

            {aiMsg && (
              <div
                style={{
                  marginTop: 10,
                  padding: '8px 12px',
                  background: 'rgba(49, 106, 112, 0.08)',
                  color: 'var(--primary)',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  fontSize: '0.84rem',
                  fontWeight: 600,
                }}
              >
                {aiMsg}
              </div>
            )}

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
                          <AppTextField
                            fullWidth
                            value={row.hanzi}
                            onChange={(e) => updatePreviewRow(rowIndex, 'hanzi', e.target.value)}
                            sx={cellInputSx}
                            slotProps={{
                              htmlInput: {
                                className: 'hanzi-font',
                                style: { fontWeight: 700, fontSize: '1.05rem' },
                              },
                            }}
                          />
                        </TableCell>
                        <TableCell>
                          <AppTextField
                            fullWidth
                            value={row.pinyin}
                            onChange={(e) => updatePreviewRow(rowIndex, 'pinyin', e.target.value)}
                            sx={cellInputSx}
                            slotProps={{ htmlInput: { style: { fontStyle: 'italic' } } }}
                          />
                        </TableCell>
                        <TableCell>
                          <AppTextField
                            fullWidth
                            value={row.meaning}
                            onChange={(e) => updatePreviewRow(rowIndex, 'meaning', e.target.value)}
                            sx={cellInputSx}
                          />
                        </TableCell>
                        <TableCell>
                          <AppTextField
                            fullWidth
                            value={row.radicals}
                            placeholder="vd: bộ nguyệt (月)"
                            onChange={(e) =>
                              updatePreviewRow(rowIndex, 'radicals', e.target.value)
                            }
                            sx={cellInputSx}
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
            <AppButton
              className="btn btn-primary"
              onClick={handleConfirmSave}
              disabled={aiAnalyzing}
            >
              💾 Lưu ({previewRows.length > 0 ? previewRows.length : 'văn bản'})
            </AppButton>
          </div>
        </div>
      </div>
    </AppDialog>
  );
};
