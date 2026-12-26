import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ManagedUser, UserRole } from '../types';
import {
  deleteManagedUser,
  fetchManagedUsers,
  saveManagedUser,
} from '../utils/apiClient';
import { usePagination } from '../utils/usePagination';
import { TablePagination } from './TablePagination';
import { AppButton } from '../ui/AppButton';
import { AppSelect } from '../ui/AppSelect';
import { AppTextField } from '../ui/AppTextField';
import { AppDialog } from '../ui/AppDialog';
import { ConfirmModal } from './ConfirmModal';
import { Table, TableBody, TableCell, TableHead, TableRow, Alert } from '@mui/material';

interface UserManagerProps {
  /** Tài khoản admin đang đăng nhập — không cho tự xóa/tự khóa. */
  currentUserId: string;
}

interface UserForm {
  id?: string;
  username: string;
  email: string;
  password: string;
  role: UserRole;
  isActive: boolean;
}

const EMPTY_FORM: UserForm = {
  username: '',
  email: '',
  password: '',
  role: 'user',
  isActive: true,
};

function userErrorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (/forbidden|42501/i.test(message)) return 'Chỉ admin mới được quản lý tài khoản.';
  if (/could not find the function|does not exist/i.test(message)) {
    return 'Chưa cài RPC quản lý tài khoản. Chạy file supabase-admin-users.sql trên Supabase SQL Editor.';
  }
  if (/supabase chưa được cấu hình|máy chủ chưa cấu hình/i.test(message)) {
    return 'Máy chủ chưa cấu hình Supabase.';
  }
  return message;
}

function formatDate(value: string): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('vi-VN');
}

export const UserManager: React.FC<UserManagerProps> = ({ currentUserId }) => {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [search, setSearch] = useState('');
  const [form, setForm] = useState<UserForm>(EMPTY_FORM);
  const [formOpen, setFormOpen] = useState(false);
  const [editInitial, setEditInitial] = useState('');
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ManagedUser | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setUsers(await fetchManagedUsers());
    } catch (err) {
      setError(userErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return users;
    return users.filter((user) =>
      [user.username, user.email, user.role].join(' ').toLowerCase().includes(query)
    );
  }, [users, search]);

  const {
    page,
    setPage,
    pageSize,
    setPageSize,
    pageItems,
  } = usePagination(filtered, { initialPageSize: 10, resetKey: search });

  const isSelf = Boolean(form.id && form.id === currentUserId);
  const isDirty = formOpen && JSON.stringify(form) !== editInitial;

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setEditInitial(JSON.stringify(EMPTY_FORM));
    setError('');
    setNotice('');
    setFormOpen(true);
  };

  const startEdit = (user: ManagedUser) => {
    const next: UserForm = {
      id: user.id,
      username: user.username,
      email: user.email,
      password: '',
      role: user.role,
      isActive: user.isActive,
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
    const username = form.username.trim();
    if (username.length < 3) {
      setError('Tên đăng nhập phải có ít nhất 3 ký tự.');
      return;
    }
    if (!form.id && form.password.length < 6) {
      setError('Mật khẩu phải có ít nhất 6 ký tự.');
      return;
    }
    if (form.password && form.password.length < 6) {
      setError('Mật khẩu phải có ít nhất 6 ký tự.');
      return;
    }

    setSaving(true);
    setError('');
    setNotice('');
    try {
      const saved = await saveManagedUser({
        id: form.id,
        username,
        password: form.password,
        email: form.email.trim(),
        role: form.role,
        isActive: form.isActive,
      });
      setUsers((prev) => {
        const next = prev.filter((user) => user.id !== saved.id);
        next.push(saved);
        return next.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      });
      setForm(EMPTY_FORM);
      setFormOpen(false);
      setNotice(form.id ? 'Đã cập nhật tài khoản.' : 'Đã tạo tài khoản.');
    } catch (err) {
      setError(userErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (user: ManagedUser) => {
    if (user.id === currentUserId) {
      setError('Không thể xóa tài khoản đang đăng nhập.');
      return;
    }
    setDeleteTarget(user);
  };

  const confirmDelete = async () => {
    const user = deleteTarget;
    if (!user) return;
    setDeleteTarget(null);

    setError('');
    setNotice('');
    try {
      await deleteManagedUser(user.id);
      setUsers((prev) => prev.filter((item) => item.id !== user.id));
      if (form.id === user.id) {
        setFormOpen(false);
        setForm(EMPTY_FORM);
      }
      setNotice('Đã xóa tài khoản.');
    } catch (err) {
      setError(userErrorMessage(err));
    }
  };

  return (
    <section>
      <div className="admin-header">
        <div>
          <h1 style={{ fontSize: '1.25rem' }}>👥 Tài khoản</h1>
          <p className="subtitle">
            Tạo, sửa, khóa và xóa tài khoản trong bảng <code>login_users</code>.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <AppButton className="btn btn-primary" onClick={openCreate}>
            ➕ Tạo tài khoản
          </AppButton>
          <AppButton className="btn" onClick={load} disabled={loading}>
            🔄 Tải lại
          </AppButton>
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

      <div className="admin-user-grid">
        <div className="chart-card">
          <div className="chart-title">
            Danh sách tài khoản ({filtered.length}/{users.length})
            {loading && <span className="chart-loading"> · đang tải…</span>}
          </div>

          <div className="toolbar-group" style={{ marginBottom: 10 }}>
            <AppTextField
              type="text"
              sx={{ minWidth: 240 }}
              placeholder="Tìm tên đăng nhập, email, vai trò…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <AppButton className="btn" onClick={() => setSearch('')}>
                ✕ Bỏ lọc
              </AppButton>
            )}
          </div>

          {filtered.length === 0 ? (
            <p className="chart-empty">Không có tài khoản nào khớp.</p>
          ) : (
            <div className="radical-table-wrap">
              <Table className="radical-table">
                <TableHead>
                  <TableRow>
                    <TableCell component="th">Tên đăng nhập</TableCell>
                    <TableCell component="th">Email</TableCell>
                    <TableCell component="th">Vai trò</TableCell>
                    <TableCell component="th">Trạng thái</TableCell>
                    <TableCell component="th">Ngày tạo</TableCell>
                    <TableCell component="th" />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {pageItems.map((user) => (
                    <TableRow key={user.id}>
                      <TableCell data-label="Tên đăng nhập">
                        {user.username}
                        {user.id === currentUserId && (
                          <span className="admin-self-badge">Bạn</span>
                        )}
                      </TableCell>
                      <TableCell data-label="Email">{user.email || '—'}</TableCell>
                      <TableCell data-label="Vai trò">
                        <span className={`role-badge ${user.role === 'admin' ? 'admin' : ''}`}>
                          {user.role === 'admin' ? 'Admin' : 'Người dùng'}
                        </span>
                      </TableCell>
                      <TableCell data-label="Trạng thái">
                        <span className={`status-pill ${user.isActive ? 'status-2' : 'status-0'}`}>
                          {user.isActive ? 'Hoạt động' : 'Đã khóa'}
                        </span>
                      </TableCell>
                      <TableCell data-label="Ngày tạo">{formatDate(user.createdAt)}</TableCell>
                      <TableCell className="radical-actions">
                        <AppButton className="btn" onClick={() => startEdit(user)}>
                          ✏️ Sửa
                        </AppButton>
                        <AppButton
                          className="btn btn-danger"
                          onClick={() => handleDelete(user)}
                          disabled={user.id === currentUserId}
                          title={
                            user.id === currentUserId
                              ? 'Không thể xóa tài khoản đang đăng nhập'
                              : 'Xóa tài khoản'
                          }
                        >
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
            itemLabel="tài khoản"
          />
        </div>
      </div>

      <AppDialog
        open={formOpen}
        onClose={requestCloseForm}
        width={520}
        role="dialog"
        labelledBy="user-form-title"
      >
        <div className="modal-header">
          <div>
            <h2
              id="user-form-title"
              style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}
            >
              {form.id ? '✏️ Sửa tài khoản' : '➕ Tạo tài khoản'}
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
            <label className="auth-label" htmlFor="user-username">
              Tên đăng nhập *
            </label>
            <AppTextField
              id="user-username"
              fullWidth
              value={form.username}
              placeholder="ví dụ: an.nguyen"
              slotProps={{ htmlInput: { maxLength: 50 } }}
              onChange={(e) => setForm({ ...form, username: e.target.value })}
            />
          </div>

          <div className="radical-form-row">
            <label className="auth-label" htmlFor="user-email">
              Email
            </label>
            <AppTextField
              id="user-email"
              fullWidth
              type="email"
              value={form.email}
              placeholder="ví dụ: an@example.com"
              slotProps={{ htmlInput: { maxLength: 200 } }}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </div>

          <div className="radical-form-row">
            <label className="auth-label" htmlFor="user-password">
              Mật khẩu {form.id ? '(để trống nếu giữ nguyên)' : '*'}
            </label>
            <AppTextField
              id="user-password"
              fullWidth
              type="password"
              value={form.password}
              placeholder="ít nhất 6 ký tự"
              autoComplete="new-password"
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />
          </div>

          <div className="radical-form-row">
            <label className="auth-label" htmlFor="user-role">
              Vai trò
            </label>
            <AppSelect
              id="user-role"
              fullWidth
              value={form.role}
              disabled={isSelf}
              options={[
                { value: 'user', label: 'Người dùng' },
                { value: 'admin', label: 'Admin' },
              ]}
              onChange={(value) => setForm({ ...form, role: value as UserRole })}
            />
          </div>

          <label className="admin-checkbox-row">
            <input
              type="checkbox"
              checked={form.isActive}
              disabled={isSelf}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
            />
            <span>Đang hoạt động (cho phép đăng nhập)</span>
          </label>

          {isSelf && (
            <p className="chart-empty" style={{ marginBottom: 10 }}>
              Không thể tự hạ quyền hoặc khóa tài khoản đang đăng nhập.
            </p>
          )}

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
              {saving ? 'Đang lưu…' : form.id ? '💾 Cập nhật' : '➕ Tạo'}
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
        isOpen={Boolean(deleteTarget)}
        title="Xóa tài khoản?"
        message={
          deleteTarget
            ? `Xóa tài khoản "${deleteTarget.username}"? Toàn bộ bài học của tài khoản này cũng sẽ bị xóa.`
            : undefined
        }
        confirmLabel="🗑️ Xóa"
        cancelLabel="Hủy"
        danger
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
};
