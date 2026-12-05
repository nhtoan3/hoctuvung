import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AdminOverview, AdminReportRow, AdminStatsPoint } from '../types';
import {
  fetchAdminLessonReport,
  fetchAdminLessonStats,
  fetchAdminOverview,
} from '../utils/apiClient';

interface AdminReportsProps {
  onClose: () => void;
  /** Ẩn nút thoát khi được nhúng trong Admin manager. */
  embedded?: boolean;
}

const PAGE_SIZE = 50;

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
        fetchAdminLessonReport(from, to, PAGE_SIZE, page * PAGE_SIZE),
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
  }, [from, to, period, page]);

  useEffect(() => {
    load();
  }, [load]);

  const maxLessons = useMemo(
    () => Math.max(1, ...stats.map((point) => point.lessons)),
    [stats]
  );

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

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
          <h1 style={{ fontSize: '1.25rem' }}>📊 Báo cáo admin</h1>
          <p className="subtitle">
            Thống kê bài học theo người dùng, ngày tạo và chế độ công khai. Chỉ hiển thị metadata.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn" onClick={exportCsv} disabled={rows.length === 0}>
            ⬇️ Xuất CSV
          </button>
          <button className="btn" onClick={load} disabled={loading}>
            🔄 Tải lại
          </button>
          {!embedded && (
            <button className="btn btn-primary" onClick={onClose}>
              ← Về bài học
            </button>
          )}
        </div>
      </div>

      <div className="toolbar-card admin-filters">
        <div className="toolbar-group">
          <label className="auth-label" htmlFor="report-from">
            Từ ngày
          </label>
          <input
            id="report-from"
            type="date"
            className="preview-input"
            value={from}
            onChange={(e) => applyFilter(() => setFrom(e.target.value))}
          />

          <label className="auth-label" htmlFor="report-to">
            Đến ngày
          </label>
          <input
            id="report-to"
            type="date"
            className="preview-input"
            value={to}
            onChange={(e) => applyFilter(() => setTo(e.target.value))}
          />

          {(from || to) && (
            <button
              className="btn"
              onClick={() =>
                applyFilter(() => {
                  setFrom('');
                  setTo('');
                })
              }
            >
              ✕ Xoá lọc
            </button>
          )}
        </div>

        <div className="toolbar-group">
          {(['day', 'week', 'month'] as const).map((value) => (
            <button
              key={value}
              className={`btn ${period === value ? 'active' : ''}`}
              onClick={() => applyFilter(() => setPeriod(value))}
            >
              Theo {PERIOD_LABELS[value].toLowerCase()}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="sync-error-banner">⚠️ {error}</div>}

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

      <div className="table-wrap">
        <table className="vocab-table report-table">
          <thead>
            <tr>
              <th>Người dùng</th>
              <th>Bài học</th>
              <th>Ngày tạo</th>
              <th>Trạng thái</th>
              <th style={{ textAlign: 'right' }}>Số từ</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ textAlign: 'center', padding: '32px 16px' }}>
                  {loading ? 'Đang tải báo cáo…' : 'Không có bài học nào trong khoảng thời gian này.'}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={`${row.username}:${row.lessonId}`}>
                  <td>
                    <strong>{row.username || '(không rõ)'}</strong>
                    {row.email && (
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{row.email}</div>
                    )}
                  </td>
                  <td>{row.lessonName}</td>
                  <td>{formatDay(row.createdOn)}</td>
                  <td>
                    <span className={`status-pill ${row.isPublic ? 'status-2' : 'status-1'}`}>
                      {row.isPublic ? 'Công khai' : 'Riêng tư'}
                    </span>
                  </td>
                  <td style={{ textAlign: 'right' }}>{row.itemCount}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="pagination">
        <span>
          Tổng {total} bài · Trang {page + 1} / {totalPages}
        </span>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className="btn"
            disabled={page === 0 || loading}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
          >
            ← Trước
          </button>
          <button
            className="btn"
            disabled={page + 1 >= totalPages || loading}
            onClick={() => setPage((p) => p + 1)}
          >
            Sau →
          </button>
        </div>
      </div>
    </section>
  );
};
