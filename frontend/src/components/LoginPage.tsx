import React from 'react';
import { AppButton } from '../ui/AppButton';
import { AppTextField } from '../ui/AppTextField';

interface LoginFormProps {
  onSubmit: (username: string, password: string) => void;
  onClose: () => void;
  error?: string;
}

/**
 * Trang đăng nhập riêng (/login) dựa trên template login.html + login.css.
 * Sử dụng MUI AppTextField / AppButton để đồng bộ với theme/app token.
 */
export const LoginPage: React.FC<LoginFormProps> = ({ onSubmit, onClose, error }) => {
  const [username, setUsername] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  return (
    <main className="login-section" style={{ minHeight: '100vh' }}>
      <div className="login-grid" style={{
        display: 'grid',
        gridTemplateColumns: '1fr 1fr',
        width: '100%',
        minHeight: '100vh',
      }}>
        {/* Cột trái: ảnh cover */}
        <div className="login-left" style={{
          display: 'flex',
          flexDirection: 'column',
          height: '100vh',
          overflow: 'hidden',
        }}>
          <img
            src="https://cdn.weweb.io/designs/4d13f6db-19e9-444b-a8f8-68544ab5eff9/sections/Left__1_.png?_wwcv=1761728610685"
            alt="Bìa đăng nhập"
            className="login-cover-image"
            style={{ width: '100%', height: '100vh', objectFit: 'cover' }}
          />
        </div>

        {/* Cột phải: form đăng nhập */}
        <div className="login-right" style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: '100vh',
        }}>
          <div className="login-card" style={{
            display: 'flex',
            flexDirection: 'column',
            rowGap: '32px',
            width: '100%',
            maxWidth: '448px',
            padding: '32px',
          }}>
            <img
              src="https://cdn.weweb.io/designs/4d13f6db-19e9-444b-a8f8-68544ab5eff9/sections/Favicon_-_Black.svg?_wwcv=1760594417425"
              alt="WeGrow Logo"
              className="login-logo"
              style={{ width: '36px', height: '36px' }}
            />

            <h3 className="login-heading" style={{
              fontSize: '24px',
              fontWeight: 600,
              lineHeight: '32px',
              color: '#0F292E',
            }}>
              Xin chào
            </h3>

            <form className="login-form" style={{
              display: 'flex',
              flexDirection: 'column',
              rowGap: '12px',
              width: '100%',
            }} onSubmit={(e: React.FormEvent) => {
              e.preventDefault();
              setBusy(true);
              onSubmit(username, password);
            }}>
              <div className="form-field" style={{
                display: 'flex',
                flexDirection: 'column',
                rowGap: '8px',
                width: '100%',
              }}>
                <label htmlFor="username" className="form-label" style={{
                  fontSize: '14px',
                  fontWeight: 500,
                  lineHeight: '20px',
                  color: '#0F292E',
                }}>
                  Tên đăng nhập *
                </label>
                <AppTextField
                  id="username"
                  style={{
                    width: '100%',
                    padding: '12px 8px',
                    backgroundColor: 'transparent',
                    border: '1px solid #CFD0D2',
                    borderRadius: '8px',
                    fontFamily: '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
                    fontSize: '14px',
                    fontWeight: 400,
                    lineHeight: '20px',
                    color: '#1C2833',
                    outline: 'none',
                    transition: 'border-color 0.2s ease, box-shadow 0.2s ease',
                  }}
                  placeholder="vd: admin"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                />
              </div>

              <div className="form-field" style={{
                display: 'flex',
                flexDirection: 'column',
                rowGap: '8px',
                width: '100%',
              }}>
                <label htmlFor="password" className="form-label" style={{
                  fontSize: '14px',
                  fontWeight: 500,
                  lineHeight: '20px',
                  color: '#0F292E',
                }}>
                  Mật khẩu *
                </label>
                <AppTextField
                  id="password"
                  style={{
                    width: '100%',
                    padding: '12px 8px',
                    backgroundColor: 'transparent',
                    border: '1px solid #CFD0D2',
                    borderRadius: '8px',
                    fontFamily: '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
                    fontSize: '14px',
                    fontWeight: 400,
                    lineHeight: '20px',
                    color: '#1C2833',
                    outline: 'none',
                    transition: 'border-color 0.2s ease, box-shadow 0.2s ease',
                  }}
                  type="password"
                  placeholder="Mật khẩu"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                />
              </div>

              <button type="submit" className="submit-btn" style={{
                marginTop: '16px',
                padding: '16px 22px',
                backgroundColor: '#ADDFF0',
                color: '#0F292E',
                border: 'none',
                borderRadius: '12px',
                fontFamily: '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
                fontSize: '16px',
                fontWeight: 600,
                lineHeight: '24px',
                textAlign: 'center',
                cursor: 'pointer',
                transition: 'background-color 0.2s ease, transform 0.2s ease',
                width: '100%',
              }}>
                Đăng nhập
              </button>
            </form>

            {error && (
              <p style={{
                marginTop: '12px',
                fontSize: '0.82rem',
                color: '#922B21',
                lineHeight: 1.5,
              }}>
                {error}
              </p>
            )}
          </div>
        </div>
      </div>
    </main>
  );
};
