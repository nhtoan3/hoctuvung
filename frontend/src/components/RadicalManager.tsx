import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ParsedRadicalRow, Radical } from '../types';
import { deleteRadical, deleteRadicals, importRadicals, saveRadical } from '../utils/apiClient';
import {
  parseRadicalExcelFile,
  parseRadicalText,
  parseRadicalWordFile,
} from '../utils/importParsers';
import { applyRadicals, refreshRadicals } from '../utils/radicalLibrary';
import { usePagination } from '../utils/usePagination';
import { TablePagination } from './TablePagination';
import { AppButton } from '../ui/AppButton';
import { AppTextField } from '../ui/AppTextField';
import { AppDialog } from '../ui/AppDialog';
import { ConfirmModal } from './ConfirmModal';
import { Table, TableBody, TableCell, TableHead, TableRow, Alert } from '@mui/material';

interface RadicalManagerProps {
  onClose: () => void;
  /** Ẩn nút thoát khi được nhúng trong Admin manager. */
  embedded?: boolean;
}

interface FormState {
  id?: string;
  radical: string;
  variants: string;
  name: string;
  meaning: string;
}

const EMPTY_FORM: FormState = {
  radical: '',
  variants: '',
  name: '',
  meaning: '',
};

function sortRadicals(rows: Radical[]): Radical[] {
  return [...rows].sort((a, b) => a.radical.localeCompare(b.radical, 'zh-Hans-CN'));
}

function adminErrorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (/forbidden|42501/i.test(message)) return 'Chỉ admin mới được thay đổi thư viện bộ thủ.';
  if (/could not find the function|does not exist/i.test(message)) {
    return 'Chưa cài RPC bộ thủ. Chạy file supabase-radicals.sql trên Supabase SQL Editor.';
  }
  if (/supabase chưa được cấu hình|máy chủ chưa cấu hình/i.test(message)) {
    return 'Máy chủ chưa cấu hình Supabase.';
  }
  return message;
}

export const RadicalManager: React.FC<RadicalManagerProps> = ({ onClose, embedded = false }) => {
  const [radicals, setRadicals] = useState<Radical[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formOpen, setFormOpen] = useState(false);
  const [editInitial, setEditInitial] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<
    { kind: 'one'; row: Radical } | { kind: 'many'; ids: string[] } | null
  >(null);
  const [saving, setSaving] = useState(false);

  const [manualText, setManualText] = useState('');
  const [fileRows, setFileRows] = useState<ParsedRadicalRow[]>([]);
  const [fileName, setFileName] = useState('');
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const rows = await refreshRadicals();
      setRadicals(rows);
      const valid = new Set(rows.map((row) => row.id));
      setSelectedIds((prev) => {
        const next = new Set([...prev].filter((id) => valid.has(id)));
        return next.size === prev.size ? prev : next;
      });
    } catch (err) {
      setError(adminErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const commit = (next: Radical[]) => {
    const sorted = sortRadicals(next);
    setRadicals(sorted);
    applyRadicals(sorted);
    setSelectedIds((prev) => {
      const valid = new Set(sorted.map((row) => row.id));
      const kept = new Set([...prev].filter((id) => valid.has(id)));
      return kept.size === prev.size ? prev : kept;
    });
  };

  const previewRows = useMemo<ParsedRadicalRow[]>(
    () => (fileRows.length > 0 ? fileRows : parseRadicalText(manualText)),
    [fileRows, manualText]
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return radicals;
    return radicals.filter((row) =>
      [row.radical, row.variants, row.name, row.meaning]
        .join(' ')
        .toLowerCase()
        .includes(query)
    );
  }, [radicals, search]);

  const {
    page,
    setPage,
    pageSize,
    setPageSize,
    pageItems,
  } = usePagination(filtered, { initialPageSize: 10, resetKey: search });

  const visibleIds = useMemo(() => pageItems.map((row) => row.id), [pageItems]);
  const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
  const someSelected = visibleIds.some((id) => selectedIds.has(id));

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected && !allSelected;
    }
  }, [someSelected, allSelected]);

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        visibleIds.forEach((id) => next.delete(id));
      } else {
        visibleIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const isDirty = formOpen && JSON.stringify(form) !== editInitial;

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setEditInitial(JSON.stringify(EMPTY_FORM));
    setError('');
    setNotice('');
    setFormOpen(true);
  };

  const startEdit = (row: Radical) => {
    const next: FormState = {
      id: row.id,
      radical: row.radical,
      variants: row.variants,
      name: row.name,
      meaning: row.meaning,
    };
    setForm(next);
    setEditInitial(JSON.stringify(next));
    setError('');
    setNotice('');
    setFormOpen(true);
  };

  const closeForm = () => {
    setDiscardConfirmOpen(false);
    setFormOpen(false);
    setForm(EMPTY_FORM);
    setError('');
  };

  const requestCloseForm = () => {
    if (saving) return;
    if (isDirty) {
      setDiscardConfirmOpen(true);
      return;
    }
    closeForm();
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    const radical = form.radical.trim();
    const name = form.name.trim();
    if (!radical) {
      setError('Bộ thủ không được để trống.');
      return;
    }
    if (!name) {
      setError('Tên Hán Việt không được để trống.');
      return;
    }

    setSaving(true);
    setError('');
    setNotice('');
    try {
      const saved = await saveRadical({
        id: form.id,
        radical,
        variants: form.variants.trim(),
        name,
        meaning: form.meaning.trim(),
      });
      const next = radicals.filter((row) => row.id !== saved.id);
      next.push(saved);
      commit(next);
      setForm(EMPTY_FORM);
      setFormOpen(false);
      setNotice(form.id ? 'Đã cập nhật bộ thủ.' : 'Đã thêm bộ thủ.');
    } catch (err) {
      setError(adminErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (row: Radical) => {
    setDeleteConfirm({ kind: 'one', row });
  };

  const handleDeleteSelected = () => {
    const ids = [...selectedIds].filter((id) => radicals.some((row) => row.id === id));
    if (ids.length === 0) return;
    setDeleteConfirm({ kind: 'many', ids });
  };

  const confirmDelete = async () => {
    const target = deleteConfirm;
    if (!target) return;
    setDeleteConfirm(null);
    setError('');
    setNotice('');
    try {
      if (target.kind === 'one') {
        const row = target.row;
        await deleteRadical(row.id);
        commit(radicals.filter((item) => item.id !== row.id));
        setSelectedIds((prev) => {
          if (!prev.has(row.id)) return prev;
          const next = new Set(prev);
          next.delete(row.id);
          return next;
        });
        if (form.id === row.id) setForm(EMPTY_FORM);
        setNotice('Đã xóa bộ thủ.');
      } else {
        const ids = target.ids;
        const count = await deleteRadicals(ids);
        const removed = new Set(ids);
        commit(radicals.filter((row) => !removed.has(row.id)));
        if (form.id && removed.has(form.id)) setForm(EMPTY_FORM);
        setSelectedIds(new Set());
        setNotice(`Đã xóa ${count || ids.length} bộ thủ.`);
      }
    } catch (err) {
      setError(adminErrorMessage(err));
    }
  };

  const handleFile = async (file: File) => {
    setError('');
    setNotice('');
    setFileRows([]);
    setFileName(file.name);
    try {
      const lower = file.name.toLowerCase();
      let rows: ParsedRadicalRow[] = [];
      if (lower.endsWith('.docx')) {
        rows = await parseRadicalWordFile(file);
      } else if (lower.endsWith('.txt')) {
        rows = parseRadicalText(await file.text());
      } else {
        rows = await parseRadicalExcelFile(file);
      }
      setFileRows(rows);
      if (rows.length === 0) {
        setError('Không đọc được dòng bộ thủ nào từ file. Kiểm tra thứ tự cột: Bộ thủ | Biến thể | Tên Hán Việt | Ý nghĩa.');
      }
    } catch (err) {
      setError(adminErrorMessage(err));
    }
  };

  const handleImport = async () => {
    if (previewRows.length === 0) return;
    setImporting(true);
    setError('');
    setNotice('');
    try {
      const count = await importRadicals(previewRows);
      await load();
      setManualText('');
      setFileRows([]);
      setFileName('');
      setImportOpen(false);
      setNotice(`Đã nhập ${count} bộ thủ (trùng mã bộ thủ sẽ được cập nhật).`);
    } catch (err) {
      setError(adminErrorMessage(err));
    } finally {
      setImporting(false);
    }
  };

  return (
    <section className="admin-reports">
      <div className="admin-header">
        <div>
          <h1 style={{ fontSize: '1.25rem' }}>🧩 Bộ thủ</h1>
          <p className="subtitle">
            Quản lý bộ thủ dùng để phân tích từ vựng. Chỉ admin được thêm, sửa, xóa và nhập file.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <AppButton className="btn btn-primary" onClick={openCreate}>
            ➕ Thêm bộ thủ
          </AppButton>
          <AppButton
            className="btn"
            onClick={() => {
              setError('');
              setNotice('');
              setImportOpen(true);
            }}
          >
            📥 Nhập bộ thủ
          </AppButton>
          <AppButton className="btn" onClick={load} disabled={loading}>
            🔄 Tải lại
          </AppButton>
          {!embedded && (
            <AppButton className="btn btn-primary" onClick={onClose}>
              ← Về bài học
            </AppButton>
          )}
        </div>
      </div>

      {(error || notice) && (
        <Alert
          severity={error ? 'error' : 'success'}
          onClose={() => (error ? setError('') : setNotice(''))}
          sx={{ mb: 2 }}
        >
          {error || notice}
        </Alert>
      )}

      <div className="chart-card">
        <div className="chart-title">
          Danh sách bộ thủ ({filtered.length}/{radicals.length})
          {loading && <span className="chart-loading"> · đang tải…</span>}
        </div>

        <div className="toolbar-group" style={{ marginBottom: 10 }}>
          <AppTextField
            type="text"
            sx={{ minWidth: 240 }}
            placeholder="Tìm bộ thủ, biến thể, tên hoặc nghĩa…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <AppButton className="btn" onClick={() => setSearch('')}>
              ✕ Bỏ lọc
            </AppButton>
          )}
          {selectedIds.size > 0 && (
            <span className="chart-empty">Đã chọn {selectedIds.size} bộ thủ</span>
          )}
          <AppButton
            className="btn btn-danger"
            onClick={handleDeleteSelected}
            disabled={selectedIds.size === 0}
          >
            🗑️ Xóa chọn
          </AppButton>
          {selectedIds.size > 0 && (
            <AppButton className="btn" onClick={() => setSelectedIds(new Set())}>
              Bỏ chọn
            </AppButton>
          )}
        </div>

        {filtered.length === 0 ? (
          <p className="chart-empty">Không có bộ thủ nào khớp.</p>
        ) : (
          <div className="radical-table-wrap">
            <Table className="radical-table">
              <TableHead>
                <TableRow>
                  <TableCell component="th" className="radical-check">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleAll}
                      title="Chọn tất cả"
                      aria-label="Chọn tất cả"
                    />
                  </TableCell>
                  <TableCell component="th">Bộ thủ</TableCell>
                  <TableCell component="th">Biến thể</TableCell>
                  <TableCell component="th">Tên Hán Việt</TableCell>
                  <TableCell component="th">Ý nghĩa cốt lõi</TableCell>
                  <TableCell component="th" />
                </TableRow>
              </TableHead>
              <TableBody>
                {pageItems.map((row) => (
                  <TableRow key={row.id} className={selectedIds.has(row.id) ? 'selected-row' : ''}>
                    <TableCell className="radical-check">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(row.id)}
                        onChange={() => toggleOne(row.id)}
                        aria-label={`Chọn bộ thủ ${row.radical}`}
                      />
                    </TableCell>
                    <TableCell className="radical-cell" data-label="Bộ thủ">
                      {row.radical}
                    </TableCell>
                    <TableCell className="radical-cell" data-label="Biến thể">
                      {row.variants || '—'}
                    </TableCell>
                    <TableCell data-label="Tên Hán Việt">{row.name}</TableCell>
                    <TableCell data-label="Ý nghĩa cốt lõi">{row.meaning || '—'}</TableCell>
                    <TableCell className="radical-actions">
                      <AppButton className="btn" onClick={() => startEdit(row)}>
                        ✏️ Sửa
                      </AppButton>
                      <AppButton className="btn btn-danger" onClick={() => handleDelete(row)}>
                        🗑️
                      </AppButton>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <TablePagination
          page={page}
          pageSize={pageSize}
          total={filtered.length}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          itemLabel="bộ thủ"
        />
      </div>

      <AppDialog
        open={importOpen}
        onClose={() => {
          if (!importing) setImportOpen(false);
        }}
        width={620}
        role="dialog"
        labelledBy="radical-import-title"
      >
        <div className="modal-header">
          <div>
            <h2
              id="radical-import-title"
              style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}
            >
              📥 Nhập bộ thủ
            </h2>
          </div>
          <button
            className="modal-close-btn"
            type="button"
            onClick={() => {
              if (!importing) setImportOpen(false);
            }}
            title="Đóng"
            disabled={importing}
          >
            ✕
          </button>
        </div>

        <div className="modal-body">
          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          )}
          <p className="chart-empty" style={{ marginBottom: 10 }}>
            Thứ tự cột: <strong>Bộ thủ | Biến thể | Tên Hán Việt | Ý nghĩa cốt lõi</strong>. Hỗ trợ
            Excel (.xlsx/.xls/.csv), Word (.docx), text (.txt) và dán trực tiếp.
          </p>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <AppButton
              className="btn"
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={importing}
            >
              📄 Chọn file
            </AppButton>
            {fileName && <span className="chart-empty">Đã chọn: {fileName}</span>}
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv,.docx,.txt,text/plain"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFile(file);
                e.target.value = '';
              }}
            />
          </div>

          <AppTextField
            fullWidth
            multiline
            minRows={5}
            value={manualText}
            placeholder={'Dán mỗi dòng một bộ thủ, ví dụ:\n日 |  | nhật | mặt trời\n水 | 氵 | thủy | nước'}
            onChange={(e) => {
              setManualText(e.target.value);
              if (fileRows.length > 0) {
                setFileRows([]);
                setFileName('');
              }
            }}
          />

          {previewRows.length > 0 && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                flexWrap: 'wrap',
                marginTop: 10,
              }}
            >
              <span className="chart-empty" style={{ margin: 0 }}>
                Xem trước {previewRows.length} bộ thủ — dòng đầu: {previewRows[0].radical}{' '}
                {previewRows[0].name}
              </span>
              <AppButton
                className="btn btn-primary"
                type="button"
                onClick={handleImport}
                disabled={importing}
              >
                {importing ? 'Đang nhập…' : `📥 Nhập (${previewRows.length})`}
              </AppButton>
            </div>
          )}
        </div>
      </AppDialog>

      <AppDialog
        open={formOpen}
        onClose={requestCloseForm}
        width={520}
        role="dialog"
        labelledBy="radical-form-title"
      >
        <div className="modal-header">
          <div>
            <h2
              id="radical-form-title"
              style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}
            >
              {form.id ? '✏️ Sửa bộ thủ' : '➕ Thêm bộ thủ'}
            </h2>
          </div>
          <button
            className="modal-close-btn"
            type="button"
            onClick={requestCloseForm}
            title="Đóng"
            disabled={saving}
          >
            ✕
          </button>
        </div>

        <form className="modal-body" onSubmit={handleSave}>
          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          )}

          <div className="radical-form-row">
            <label className="auth-label" htmlFor="radical-char">
              Bộ thủ *
            </label>
            <AppTextField
              id="radical-char"
              fullWidth
              value={form.radical}
              placeholder="ví dụ: 水"
              slotProps={{ htmlInput: { maxLength: 8 } }}
              onChange={(e) => setForm({ ...form, radical: e.target.value })}
            />
          </div>

          <div className="radical-form-row">
            <label className="auth-label" htmlFor="radical-variants">
              Biến thể
            </label>
            <AppTextField
              id="radical-variants"
              fullWidth
              value={form.variants}
              placeholder="ví dụ: 氵, 氺"
              onChange={(e) => setForm({ ...form, variants: e.target.value })}
            />
          </div>

          <div className="radical-form-row">
            <label className="auth-label" htmlFor="radical-name">
              Tên Hán Việt *
            </label>
            <AppTextField
              id="radical-name"
              fullWidth
              value={form.name}
              placeholder="ví dụ: thủy"
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </div>

          <div className="radical-form-row">
            <label className="auth-label" htmlFor="radical-meaning">
              Ý nghĩa cốt lõi
            </label>
            <AppTextField
              id="radical-meaning"
              fullWidth
              multiline
              minRows={2}
              value={form.meaning}
              placeholder="ví dụ: nước"
              onChange={(e) => setForm({ ...form, meaning: e.target.value })}
            />
          </div>

          <div
            style={{
              display: 'flex',
              gap: 8,
              flexWrap: 'wrap',
              justifyContent: 'flex-end',
              marginTop: 16,
            }}
          >
            <AppButton className="btn" type="button" onClick={requestCloseForm} disabled={saving}>
              Hủy
            </AppButton>
            <AppButton className="btn btn-primary" type="submit" disabled={saving}>
              {saving ? 'Đang lưu…' : form.id ? '💾 Cập nhật' : '➕ Thêm'}
            </AppButton>
          </div>
        </form>
      </AppDialog>

      <ConfirmModal
        isOpen={discardConfirmOpen}
        title="Bỏ thay đổi chưa lưu?"
        message="Bạn có muốn bỏ thay đổi mà không lưu?"
        confirmLabel="Bỏ thay đổi"
        cancelLabel="Ở lại"
        danger
        onConfirm={closeForm}
        onCancel={() => setDiscardConfirmOpen(false)}
      />

      <ConfirmModal
        isOpen={Boolean(deleteConfirm)}
        title={
          deleteConfirm?.kind === 'many'
            ? `Xóa ${deleteConfirm.ids.length} bộ thủ đã chọn?`
            : 'Xóa bộ thủ?'
        }
        message={
          deleteConfirm?.kind === 'one'
            ? `Xóa bộ thủ "${deleteConfirm.row.radical} (${deleteConfirm.row.name})"?`
            : undefined
        }
        confirmLabel="🗑️ Xóa"
        cancelLabel="Hủy"
        danger
        onConfirm={confirmDelete}
        onCancel={() => setDeleteConfirm(null)}
      />
    </section>
  );
};
