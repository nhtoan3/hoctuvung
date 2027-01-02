import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AdminOverview, AdminReportRow, AdminStatsPoint } from '../types';
import {
  fetchAdminLessonReport,
  fetchAdminLessonStats,
  fetchAdminOverview,
} from '../utils/apiClient';
import { TablePagination } from './TablePagination';
import { AppButton } from '../ui/AppButton';
import { AppTextField } from '../ui/AppTextField';
import { Table, TableBody, TableCell, TableHead, TableRow, Alert } from '@mui/material';

interface AdminReportsProps {
  onClose: () => void;
  /** Ẩn nút thoát khi được nhúng trong Admin manager. */
  embedded?: boolean;
}

/** Số dòng tối đa khi chọn "Tất cả" (API giới hạn limit ở mức này). */
const ALL_REPORT_LIMIT = 5000;

const PERIOD_LABELS: Record<'day' | 'week' | 'month', string> = {
  day: 'Ngày',
  week: 'Tuần',
  month: 'Tháng',
};

function formatDay(value: string): string {
  if (!value) return '—';
  const parts = value.split('-');
  if (parts.length !== 3) return value;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function reportErrorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (/forbidden|42501/i.test(message)) return 'Tài khoản này không có quyền admin.';
  if (/could not find the function|does not exist/i.test(message)) {
    return 'Chưa cài RPC báo cáo. Chạy lại file supabase-login-users.sql trên Supabase.';
  }
  if (/supabase chưa được cấu hình|máy chủ chưa cấu hình/i.test(message)) {
    return 'Máy chủ chưa cấu hình Supabase.';
  }
  return message;
}

export const AdminReports: React.FC<AdminReportsProps> = ({ onClose, embedded = false }) => {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [stats, setStats] = useState<AdminStatsPoint[]>([]);
  const [rows, setRows] = useState<AdminReportRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [period, setPeriod] = useState<'day' | 'week' | 'month'>('day');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [ov, st, report] = await Promise.all([
        fetchAdminOverview(),
        fetchAdminLessonStats(from, to, period),
        fetchAdminLessonReport(
          from,
          to,
          pageSize > 0 ? pageSize : ALL_REPORT_LIMIT,
          pageSize > 0 ? page * pageSize : 0
        ),
      ]);
      setOverview(ov);
      setStats(st);
      setRows(report);
      setTotal(report[0]?.totalCount ?? 0);
    } catch (err) {
      setError(reportErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [from, to, period, page, pageSize]);

  useEffect(() => {
    load();
  }, [load]);

  const maxLessons = useMemo(
    () => Math.max(1, ...stats.map((point) => point.lessons)),
    [stats]
  );

  const applyFilter = (updater: () => void) => {
    updater();
    setPage(0);
  };

  const exportCsv = () => {
    const header = ['Tên đăng nhập', 'Email', 'Bài học', 'Ngày tạo', 'Công khai', 'Số từ'];
    const lines = rows.map((row) => [
      row.username,
      row.email,
      row.lessonName,
      row.createdOn,
      row.isPublic ? 'Có' : 'Không',
      String(row.itemCount),
    ]);
    const csv = [header, ...lines]
      .map((cols) => cols.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `bao-cao-bai-hoc-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="admin-reports">
      <div className="admin-header">
        <div>
          <h1 style={{ fontSize: '1.25rem' }}>📊 Báo cáo</h1>
          <p className="subtitle">
            Thống kê bài học theo người dùng, ngày tạo và chế độ công khai. Chỉ hiển thị metadata.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <AppButton className="btn" onClick={exportCsv} disabled={rows.length === 0}>
            ⬇️ Xuất CSV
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

      <div className="toolbar-card admin-filters">
        <div className="toolbar-group">
          <label className="auth-label" htmlFor="report-from">
            Từ ngày
          </label>
          <AppTextField
            id="report-from"
            type="date"
            value={from}
            onChange={(e) => applyFilter(() => setFrom(e.target.value))}
            sx={{ width: 150 }}
          />

          <label className="auth-label" htmlFor="report-to">
            Đến ngày
          </label>
          <AppTextField
            id="report-to"
            type="date"
            value={to}
            onChange={(e) => applyFilter(() => setTo(e.target.value))}
            sx={{ width: 150 }}
          />

          {(from || to) && (
            <AppButton
              className="btn"
              onClick={() =>
                applyFilter(() => {
                  setFrom('');
                  setTo('');
                })
              }
            >
              ✕ Xoá lọc
            </AppButton>
          )}
        </div>

        <div className="toolbar-group">
          {(['day', 'week', 'month'] as const).map((value) => (
            <AppButton
              key={value}
              className={`btn ${period === value ? 'active' : ''}`}
              onClick={() => applyFilter(() => setPeriod(value))}
            >
              Theo {PERIOD_LABELS[value].toLowerCase()}
            </AppButton>
          ))}
        </div>
      </div>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      <div className="admin-reports-grid">
        <div className="admin-reports-summary">
          <div className="stat-grid">
            <div className="stat-card">
              <span className="stat-label">Tổng tài khoản</span>
              <span className="stat-value">{overview?.totalUsers ?? '—'}</span>
            </div>
            <div className="stat-card">
              <span className="stat-label">Tổng bài học</span>
              <span className="stat-value">{overview?.totalLessons ?? '—'}</span>
            </div>
            <div className="stat-card">
              <span className="stat-label">Bài công khai</span>
              <span className="stat-value">{overview?.publicLessons ?? '—'}</span>
            </div>
            <div className="stat-card">
              <span className="stat-label">Tạo trong tháng</span>
              <span className="stat-value">{overview?.lessonsThisMonth ?? '—'}</span>
            </div>
          </div>

          <div className="chart-card">
            <div className="chart-title">
              Số bài tạo theo {PERIOD_LABELS[period].toLowerCase()}
              {loading && <span className="chart-loading"> · đang tải…</span>}
            </div>

            {stats.length === 0 ? (
              <p className="chart-empty">Chưa có dữ liệu trong khoảng thời gian này.</p>
            ) : (
              <div className="chart-bars">
                {stats.map((point) => {
                  const height = Math.max(4, Math.round((point.lessons / maxLessons) * 100));
                  return (
                    <div className="chart-bar" key={point.periodStart}>
                      <span className="chart-bar-value">{point.lessons}</span>
                      <div className="chart-bar-track">
                        <div
                          className="chart-bar-fill"
                          style={{ height: `${height}%` }}
                          title={`${point.lessons} bài · ${point.users} user · ${point.publicLessons} công khai`}
                        />
                      </div>
                      <span className="chart-bar-label">{formatDay(point.periodStart)}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="admin-reports-table-col">
          <div className="table-wrap">
            <Table className="vocab-table report-table">
              <TableHead>
                <TableRow>
                  <TableCell component="th">Người dùng</TableCell>
                  <TableCell component="th">Bài học</TableCell>
                  <TableCell component="th">Ngày tạo</TableCell>
                  <TableCell component="th">Trạng thái</TableCell>
                  <TableCell component="th" style={{ textAlign: 'right' }}>Số từ</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} style={{ textAlign: 'center', padding: '32px 16px' }}>
                      {loading ? 'Đang tải báo cáo…' : 'Không có bài học nào trong khoảng thời gian này.'}
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((row) => (
                    <TableRow key={`${row.username}:${row.lessonId}`}>
                      <TableCell>
                        <strong>{row.username || '(không rõ)'}</strong>
                        {row.email && (
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{row.email}</div>
                        )}
                      </TableCell>
                      <TableCell>{row.lessonName}</TableCell>
                      <TableCell>{formatDay(row.createdOn)}</TableCell>
                      <TableCell>
                        <span className={`status-pill ${row.isPublic ? 'status-2' : 'status-1'}`}>
                          {row.isPublic ? 'Công khai' : 'Riêng tư'}
                        </span>
                      </TableCell>
                      <TableCell style={{ textAlign: 'right' }}>{row.itemCount}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          <TablePagination
            page={page + 1}
            pageSize={pageSize}
            total={total}
            onPageChange={(next) => setPage(Math.max(0, next - 1))}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(0);
            }}
            itemLabel="bài"
          />
        </div>
      </div>
    </section>
  );
};
