import React from 'react';
import { AppButton } from '../ui/AppButton';
import { PageHeader } from './PageHeader';
import { useThemeMode } from './ThemeModeProvider';

/**
 * Màn Cài đặt (`/settings`): hiện chỉ có lựa chọn giao diện Sáng/Tối,
 * lưu vào `tuvung_color_mode_v1` qua `ThemeModeProvider`.
 */
export const SettingsView: React.FC = () => {
  const { mode, setMode } = useThemeMode();

  return (
    <div className="settings-view">
      <PageHeader
        title="⚙️ Cài đặt"
        subtitle="Tùy chỉnh giao diện hiển thị trên trình duyệt này."
      />

      <section className="section-block" aria-labelledby="settings-theme-title">
        <div className="section-block-head">
          <h2 id="settings-theme-title">🎨 Giao diện</h2>
          <p className="section-hint">
            Chọn chế độ sáng hoặc tối cho toàn bộ ứng dụng. Lựa chọn được lưu trên
            trình duyệt này.
          </p>
        </div>
        <div className="theme-choice-group" role="group" aria-label="Chế độ giao diện">
          <AppButton
            type="button"
            className={`btn ${mode === 'light' ? 'active' : ''}`}
            aria-pressed={mode === 'light'}
            onClick={() => setMode('light')}
          >
            ☀️ Sáng
          </AppButton>
          <AppButton
            type="button"
            className={`btn ${mode === 'dark' ? 'active' : ''}`}
            aria-pressed={mode === 'dark'}
            onClick={() => setMode('dark')}
          >
            🌙 Tối
          </AppButton>
        </div>
        <p className="section-hint">
          Đang dùng giao diện: <strong>{mode === 'dark' ? 'Tối' : 'Sáng'}</strong>
        </p>
      </section>
    </div>
  );
};
