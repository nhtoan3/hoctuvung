import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { CssBaseline } from '@mui/material';
import { ThemeProvider } from '@mui/material/styles';
import { createAppTheme } from '../theme';
import { ColorMode, loadColorMode, saveColorMode } from '../utils/uiPrefs';

interface ThemeModeContextValue {
  mode: ColorMode;
  setMode: (mode: ColorMode) => void;
  toggleMode: () => void;
}

const ThemeModeContext = createContext<ThemeModeContextValue | null>(null);

const SYSTEM_DARK_QUERY = '(prefers-color-scheme: dark)';

function resolveInitialMode(): ColorMode {
  const stored = loadColorMode();
  if (stored) return stored;
  return typeof window !== 'undefined' && window.matchMedia?.(SYSTEM_DARK_QUERY).matches
    ? 'dark'
    : 'light';
}

/**
 * Chế độ sáng/tối của toàn app. Khởi tạo đồng bộ: lựa chọn đã lưu
 * (`tuvung_color_mode_v1`) nếu có, ngược lại theo cài đặt hệ thống.
 * Chỉ khi chưa lưu lựa chọn mới nghe theo OS; bấm nút chuyển chế độ
 * sẽ lưu lựa chọn và ngừng nghe OS. Mode được ghi lên `<html>` để cả
 * CSS thuần lẫn các portal ngoài `#root` (dialog MUI, flashcard) ăn màu.
 */
export const ThemeModeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [mode, setModeState] = useState<ColorMode>(resolveInitialMode);
  const [hasStoredChoice, setHasStoredChoice] = useState<boolean>(() => loadColorMode() !== null);

  useEffect(() => {
    document.documentElement.dataset.theme = mode;
    document.documentElement.style.colorScheme = mode;
  }, [mode]);

  useEffect(() => {
    if (hasStoredChoice) return;
    const media = window.matchMedia(SYSTEM_DARK_QUERY);
    const handleChange = (event: MediaQueryListEvent) => {
      setModeState(event.matches ? 'dark' : 'light');
    };
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, [hasStoredChoice]);

  const setMode = useCallback((next: ColorMode) => {
    setModeState(next);
    saveColorMode(next);
    setHasStoredChoice(true);
  }, []);

  const toggleMode = useCallback(() => {
    setMode(mode === 'dark' ? 'light' : 'dark');
  }, [mode, setMode]);

  const theme = useMemo(() => createAppTheme(mode), [mode]);

  const value = useMemo<ThemeModeContextValue>(
    () => ({ mode, setMode, toggleMode }),
    [mode, setMode, toggleMode],
  );

  return (
    <ThemeModeContext.Provider value={value}>
      <ThemeProvider theme={theme}>
        {/* CSS base toàn cục của MUI (reset + style body/html theo theme).
            Tắt enableColorScheme vì `color-scheme` đã được set cùng data-theme. */}
        <CssBaseline enableColorScheme={false} />
        {children}
      </ThemeProvider>
    </ThemeModeContext.Provider>
  );
};

export function useThemeMode(): ThemeModeContextValue {
  const ctx = useContext(ThemeModeContext);
  if (!ctx) throw new Error('useThemeMode phải được dùng bên trong ThemeModeProvider');
  return ctx;
}
