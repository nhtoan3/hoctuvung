import React, { useState } from 'react';
import { AuthUser } from '../types';
import { AdminReports } from './AdminReports';
import { RadicalManager } from './RadicalManager';
import { UserManager } from './UserManager';

interface AdminManagerProps {
  user: AuthUser;
  onClose: () => void;
}

type AdminTab = 'reports' | 'users' | 'radicals';

const TABS: Array<{ id: AdminTab; label: string }> = [
  { id: 'reports', label: '📊 Báo cáo' },
  { id: 'users', label: '👥 Người dùng' },
  { id: 'radicals', label: '🧩 Bộ thủ' },
];

export const AdminManager: React.FC<AdminManagerProps> = ({ user, onClose }) => {
  const [tab, setTab] = useState<AdminTab>('reports');

  return (
    <section className="admin-manager">
      <div className="admin-header">
        <div>
          <h1 style={{ fontSize: '1.35rem' }}>🛡️ Quản lý hệ thống</h1>
          <p className="subtitle">
            Quản lý báo cáo bài học, tài khoản đăng nhập và thư viện bộ thủ.
          </p>
        </div>
        <button className="btn btn-primary" onClick={onClose}>
          ← Về trang chủ
        </button>
      </div>

      <nav className="nav-tabs admin-tabs" aria-label="Chức năng admin">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`tab-btn ${tab === item.id ? 'active' : ''}`}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      <div className="admin-tab-panel">
        {tab === 'reports' && <AdminReports embedded onClose={onClose} />}
        {tab === 'users' && (
          <UserManager currentUserId={user.id} />
        )}
        {tab === 'radicals' && <RadicalManager embedded onClose={onClose} />}
      </div>
    </section>
  );
};
