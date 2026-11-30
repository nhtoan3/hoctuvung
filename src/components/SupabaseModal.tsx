import React, { useState, useEffect } from 'react';
import {
  clearSupabaseConfig,
  fetchLessonsFromSupabase,
  getSupabaseConfig,
  saveSupabaseConfig,
  syncAllLessonsToSupabase,
} from '../utils/supabaseClient';
import { Lesson } from '../types';

interface SupabaseModalProps {
  isOpen: boolean;
  currentLessons: Lesson[];
  onClose: () => void;
  onLoadedFromCloud: (lessons: Lesson[]) => void;
  onStatusChange: () => void;
}

const SQL_SNIPPET = `create table if not exists public.lessons (
  id text primary key,
  name text not null,
  created_at bigint not null,
  items jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.lessons enable row level security;

drop policy if exists "Allow public read/write on lessons" on public.lessons;
create policy "Allow public read/write on lessons"
  on public.lessons for all using (true) with check (true);`;

export const SupabaseModal: React.FC<SupabaseModalProps> = ({
  isOpen,
  currentLessons,
  onClose,
  onLoadedFromCloud,
  onStatusChange,
}) => {
  const [url, setUrl] = useState('');
  const [anonKey, setAnonKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [showSql, setShowSql] = useState(false);

  const hasEnvConfig = Boolean(
    import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY
  );

  useEffect(() => {
    if (isOpen) {
      const cfg = getSupabaseConfig();
      setUrl(cfg.url);
      setAnonKey(cfg.anonKey);
      setMessage(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSaveAndTest = async (pullFromCloud: boolean) => {
    setMessage(null);
    if (!url.trim() || !anonKey.trim()) {
      setMessage({ type: 'err', text: 'Vui lòng nhập đủ Supabase URL và Anon Key.' });
      return;
    }

    setBusy(true);
    try {
      if (!hasEnvConfig) {
        saveSupabaseConfig(url, anonKey);
      }

      if (pullFromCloud) {
        const cloudLessons = await fetchLessonsFromSupabase();
        if (cloudLessons.length === 0) {
          await syncAllLessonsToSupabase(currentLessons);
          setMessage({
            type: 'ok',
            text: `Kết nối thành công! Bảng trên Supabase đang trống nên đã đồng bộ ${currentLessons.length} bài hiện tại lên cloud.`,
          });
        } else {
          onLoadedFromCloud(cloudLessons);
          setMessage({
            type: 'ok',
            text: `Kết nối thành công! Đã tải ${cloudLessons.length} bài học từ Supabase.`,
          });
        }
      } else {
        await syncAllLessonsToSupabase(currentLessons);
        setMessage({
          type: 'ok',
          text: `Đã đẩy toàn bộ ${currentLessons.length} bài học hiện tại lên Supabase.`,
        });
      }
      onStatusChange();
    } catch (err) {
      let msg = 'Lỗi kết nối Supabase';
      if (err instanceof Error) {
        msg = err.message;
      } else if (err && typeof err === 'object') {
        const e = err as Record<string, unknown>;
        msg =
          [e.message, e.details, e.hint].filter(Boolean).join(' — ') ||
          JSON.stringify(err);
      }
      setMessage({
        type: 'err',
        text: `${msg}. Hãy kiểm tra lại URL/Key và chắc chắn bạn đã chạy SQL tạo bảng "lessons".`,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = () => {
    clearSupabaseConfig();
    setUrl('');
    setAnonKey('');
    setMessage({ type: 'ok', text: 'Đã ngắt kết nối Supabase (quay về lưu localStorage).' });
    onStatusChange();
  };

  return (
    <div
      className="modal-backdrop open"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-dialog" role="dialog" aria-modal="true" style={{ maxWidth: 680 }}>
        <div className="modal-header">
          <div>
            <h2 style={{ fontSize: '1.12rem', color: 'var(--primary)', fontWeight: 700 }}>
              ☁️ Đồng bộ dữ liệu với Supabase
            </h2>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              Lưu bài học online miễn phí để mở trên mọi thiết bị
            </p>
          </div>
          <button className="modal-close-btn" onClick={onClose} title="Đóng">
            ✕
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {hasEnvConfig && (
            <div
              style={{
                padding: '10px 14px',
                background: 'var(--green-bg)',
                color: 'var(--green-text)',
                borderRadius: 8,
                fontSize: '0.86rem',
                fontWeight: 600,
              }}
            >
              ✅ Đang dùng cấu hình Supabase từ biến môi trường (Secrets / .env).
            </div>
          )}

          <div>
            <label style={{ display: 'block', fontSize: '0.84rem', fontWeight: 700, marginBottom: 4 }}>
              Project URL (Settings → API → Project URL)
            </label>
            <input
              type="text"
              className="preview-input"
              style={{ padding: '8px 10px' }}
              placeholder="https://xxxxx.supabase.co"
              value={url}
              disabled={hasEnvConfig}
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.84rem', fontWeight: 700, marginBottom: 4 }}>
              Anon Public Key (Settings → API → anon public)
            </label>
            <input
              type="password"
              className="preview-input"
              style={{ padding: '8px 10px' }}
              placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
              value={anonKey}
              disabled={hasEnvConfig}
              onChange={(e) => setAnonKey(e.target.value)}
            />
          </div>

          <div>
            <button
              type="button"
              className="btn"
              onClick={() => setShowSql((s) => !s)}
              style={{ fontSize: '0.8rem' }}
            >
              {showSql ? '▾ Ẩn SQL tạo bảng' : '▸ Xem SQL tạo bảng trên Supabase (bắt buộc chạy 1 lần)'}
            </button>

            {showSql && (
              <div style={{ marginTop: 8 }}>
                <pre
                  style={{
                    background: '#1C2833',
                    color: '#EBF3F3',
                    padding: 12,
                    borderRadius: 8,
                    fontSize: '0.78rem',
                    overflowX: 'auto',
                    lineHeight: 1.45,
                  }}
                >
                  {SQL_SNIPPET}
                </pre>
                <button
                  type="button"
                  className="btn"
                  style={{ marginTop: 6 }}
                  onClick={() => {
                    navigator.clipboard.writeText(SQL_SNIPPET);
                    setMessage({ type: 'ok', text: 'Đã copy SQL vào clipboard!' });
                  }}
                >
                  📋 Copy SQL
                </button>
              </div>
            )}
          </div>

          {message && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 8,
                fontSize: '0.86rem',
                fontWeight: 600,
                background: message.type === 'ok' ? 'var(--green-bg)' : 'var(--red-bg)',
                color: message.type === 'ok' ? 'var(--green-text)' : 'var(--red-text)',
                border: `1px solid ${message.type === 'ok' ? 'var(--green-border)' : 'var(--red-border)'}`,
              }}
            >
              {message.text}
            </div>
          )}

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              gap: 8,
              paddingTop: 10,
              borderTop: '1px solid var(--border)',
            }}
          >
            <div>
              {!hasEnvConfig && url && (
                <button type="button" className="btn btn-danger" onClick={handleDisconnect} disabled={busy}>
                  Ngắt kết nối
                </button>
              )}
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => handleSaveAndTest(false)}
              >
                ⬆️ Đẩy bài hiện tại lên Cloud
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => handleSaveAndTest(true)}
              >
                {busy ? '⏳ Đang kết nối...' : '⬇️ Kết nối & Tải từ Supabase'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
