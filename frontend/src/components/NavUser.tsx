import React, { useState } from 'react';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Typography from '@mui/material/Typography';
import { AuthUser } from '../types';
import { AppButton } from '../ui/AppButton';
import { IconLogOut } from '../ui/SidebarIcons';

interface NavUserProps {
  user: AuthUser | null;
  onSignIn: () => void;
  onSignOut: () => void;
}

/**
 * Cụm tài khoản ở góc phải thanh header trên cùng:
 * - Khách: nút "Đăng nhập" chuyển sang `/login`.
 * - Đã đăng nhập: Avatar tròn mở menu hiển thị tên, email/vai trò và "Đăng xuất".
 */
export const NavUser: React.FC<NavUserProps> = ({ user, onSignIn, onSignOut }) => {
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);

  if (!user) {
    return (
      <AppButton
        type="button"
        className="btn btn-primary topbar-signin-btn"
        onClick={onSignIn}
        aria-label="Đăng nhập"
      >
        Đăng nhập
      </AppButton>
    );
  }

  const open = Boolean(anchorEl);
  const initial = (user.username || 'U').trim().charAt(0).toUpperCase() || 'U';
  const subtitle = user.email || (user.role === 'admin' ? 'Quản trị viên' : 'Thành viên');

  return (
    <>
      <IconButton
        type="button"
        className="nav-user-trigger"
        onClick={(e) => setAnchorEl(e.currentTarget)}
        aria-label="Tài khoản"
        aria-expanded={open}
        aria-haspopup="menu"
        size="small"
      >
        <Avatar
          className="nav-user-avatar"
          sx={{ width: 32, height: 32, fontSize: '0.85rem', fontWeight: 600 }}
        >
          {initial}
        </Avatar>
      </IconButton>

      <Menu
        anchorEl={anchorEl}
        open={open}
        onClose={() => setAnchorEl(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{
          paper: {
            className: 'nav-user-menu-paper',
            sx: {
              width: 240,
              mt: 1,
              borderRadius: '10px',
              border: '1px solid var(--border)',
              backgroundImage: 'none',
            },
          },
        }}
      >
        <Box sx={{ px: 1.5, py: 1.25, display: 'flex', alignItems: 'center', gap: 1.25 }}>
          <Avatar
            className="nav-user-avatar"
            sx={{ width: 32, height: 32, fontSize: '0.85rem', fontWeight: 600 }}
          >
            {initial}
          </Avatar>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography
              variant="body2"
              noWrap
              sx={{ fontWeight: 600, fontSize: '0.88rem', color: 'var(--text)' }}
            >
              {user.username || 'Tài khoản'}
            </Typography>
            <Typography
              variant="caption"
              noWrap
              sx={{ display: 'block', fontSize: '0.76rem', color: 'var(--text-muted)' }}
            >
              {subtitle}
            </Typography>
          </Box>
        </Box>
        <Divider sx={{ borderColor: 'var(--border)' }} />
        <MenuItem
          onClick={() => {
            setAnchorEl(null);
            onSignOut();
          }}
          sx={{
            gap: 1.25,
            py: 1,
            px: 1.5,
            fontSize: '0.875rem',
            fontWeight: 500,
            color: 'var(--red-text)',
          }}
        >
          <IconLogOut className="nav-user-menu-icon" />
          <span>Đăng xuất</span>
        </MenuItem>
      </Menu>
    </>
  );
};
