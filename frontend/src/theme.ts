import { createTheme } from '@mui/material/styles';

/** Font body dùng chung cho typography MUI và CSS base (khớp rule `body` trong `index.css`). */
const BODY_FONT_FAMILY =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

/**
 * Theme MUI bám theo bảng màu / bo góc / typography hiện có của app
 * (xem các biến CSS trong `index.css`) để việc chuyển dần sang MUI
 * không làm thay đổi giao diện.
 *
 * `createAppTheme(mode)` tham số hóa màu theo chế độ sáng/tối: nhánh
 * 'light' giữ nguyên từng hex cũ; nhánh 'dark' dùng nền tối + chữ sáng
 * nhưng vẫn giữ teal đậm `#316A70` cho nền nút contained và head bảng
 * (chữ trắng, đọc được ở cả hai chế độ).
 */
export function createAppTheme(mode: 'light' | 'dark') {
  const isDark = mode === 'dark';

  const tokens = {
    backgroundDefault: isDark ? '#0A0A0A' : '#FFFFFF',
    backgroundPaper: isDark ? '#171717' : '#FFFFFF',
    textPrimary: isDark ? '#FAFAFA' : '#171717',
    textSecondary: isDark ? '#A3A3A3' : '#737373',
    divider: isDark ? 'rgba(255, 255, 255, 0.1)' : '#E5E5E5',
    softHover: isDark ? '#262626' : '#F5F5F5',
    primaryFocusShadow: isDark
      ? '0 0 0 3px rgba(255, 255, 255, 0.2)'
      : '0 0 0 3px rgba(43, 150, 192, 0.18)',
    inputHoverBorder: isDark ? '#525252' : '#D4D4D4',
    inputDisabledBg: isDark ? '#0A0A0A' : '#FAFAFA',
    tooltipBg: isDark ? '#262626' : '#171717',
    errorOutlined: {
      color: isDark ? '#F1948A' : '#922B21',
      border: isDark ? '#7B2D26' : '#F1948A',
      background: isDark ? '#33201E' : '#FFF5F5',
      hoverBorder: isDark ? '#F1948A' : '#922B21',
      hoverBackground: isDark ? '#4A2320' : '#FADBD8',
    },
  };

  return createTheme({
    palette: {
      mode,
      primary: isDark
        ? {
            main: '#FFFFFF',
            light: '#FFFFFF',
            dark: '#E5E5E5',
            contrastText: '#0A0A0A',
          }
        : {
            main: '#2B96C0',
            light: '#4DB0D6',
            dark: '#237B9E',
            contrastText: '#FFFFFF',
          },
      secondary: {
        main: isDark ? '#A3A3A3' : '#525252',
        contrastText: isDark ? '#171717' : '#FFFFFF',
      },
      error: isDark
        ? {
            main: '#E06666',
            light: '#4A2320',
            dark: '#C62828',
            contrastText: '#FFFFFF',
          }
        : {
            main: '#922B21',
            light: '#FADBD8',
            dark: '#7B241C',
            contrastText: '#FFFFFF',
          },
      success: isDark
        ? {
            main: '#66BB8A',
            light: '#1E3A2A',
            dark: '#2E7D52',
          }
        : {
            main: '#1E8449',
            light: '#D4EFDF',
            dark: '#186A3B',
          },
      warning: isDark
        ? {
            main: '#D9B44A',
            light: '#3D3310',
            dark: '#9A7D0A',
          }
        : {
            main: '#9A7D0A',
            light: '#FCF3CF',
            dark: '#7D6608',
          },
      background: {
        default: tokens.backgroundDefault,
        paper: tokens.backgroundPaper,
      },
      text: {
        primary: tokens.textPrimary,
        secondary: tokens.textSecondary,
      },
      divider: tokens.divider,
    },
    shape: {
      borderRadius: 6,
    },
    typography: {
      fontFamily: BODY_FONT_FAMILY,
      button: {
        textTransform: 'none',
        fontWeight: 500,
        fontSize: '0.84rem',
      },
    },
    components: {
      // CSS base của MUI (bật <CssBaseline /> trong ThemeModeProvider): giữ đúng
      // font/nền/chữ của app ở cả hai mode, kể cả khi rule emotion nằm sau index.css.
      MuiCssBaseline: {
        styleOverrides: {
          body: {
            fontFamily: BODY_FONT_FAMILY,
            lineHeight: 1.5,
            backgroundColor: tokens.backgroundDefault,
            color: tokens.textPrimary,
          },
        },
      },
      MuiButton: {
        defaultProps: {
          disableElevation: true,
        },
        styleOverrides: {
          root: {
            minWidth: 0,
            padding: '7px 13px',
            borderRadius: 6,
            fontFamily: 'inherit',
            fontSize: '0.84rem',
            fontWeight: 500,
            lineHeight: 1.5,
            textTransform: 'none',
            gap: 6,
            boxShadow: 'none',
            '&:hover': {
              boxShadow: 'none',
            },
            '&.Mui-disabled': {
              opacity: 0.45,
            },
          },
          outlined: {
            borderColor: tokens.divider,
            backgroundColor: tokens.backgroundPaper,
            color: tokens.textPrimary,
            '&:hover': {
              borderColor: isDark ? '#525252' : '#D4D4D4',
              backgroundColor: tokens.softHover,
            },
          },
          contained: {
            backgroundColor: isDark ? '#FFFFFF' : '#2B96C0',
            color: isDark ? '#0A0A0A' : '#FFFFFF',
            '&:hover': {
              backgroundColor: isDark ? '#E5E5E5' : '#237B9E',
            },
          },
          text: {
            '&:hover': {
              backgroundColor: tokens.softHover,
            },
          },
        },
        variants: [
          {
            props: { variant: 'outlined', color: 'error' },
            style: {
              color: tokens.errorOutlined.color,
              borderColor: tokens.errorOutlined.border,
              backgroundColor: tokens.errorOutlined.background,
              '&:hover': {
                borderColor: tokens.errorOutlined.hoverBorder,
                backgroundColor: tokens.errorOutlined.hoverBackground,
              },
            },
          },
          {
            props: { variant: 'contained', color: 'error' },
            style: {
              backgroundColor: '#922B21',
              '&:hover': {
                backgroundColor: '#7B241C',
              },
            },
          },
        ],
      },
      MuiIconButton: {
        styleOverrides: {
          root: {
            color: tokens.textSecondary,
            borderRadius: 8,
          },
        },
      },
      MuiCheckbox: {
        styleOverrides: {
          root: {
            padding: 6,
          },
        },
      },
      MuiTableCell: {
        styleOverrides: {
          root: {
            borderBottom: `1px solid ${tokens.divider}`,
            padding: '10px 12px',
            fontSize: '0.94rem',
          },
          head: {
            backgroundColor: isDark ? '#262626' : '#2B96C0',
            color: '#FAFAFA',
            fontSize: '0.88rem',
            fontWeight: 600,
            whiteSpace: 'nowrap',
          },
        },
      },
      MuiDialog: {
        styleOverrides: {
          paper: {
            borderRadius: 14,
            border: `1px solid ${tokens.divider}`,
            borderTop: isDark ? '4px solid #FFFFFF' : '4px solid #2B96C0',
            backgroundImage: 'none',
            boxShadow: '0 18px 40px rgba(0, 0, 0, 0.22)',
          },
        },
      },
      MuiPaper: {
        defaultProps: {
          elevation: 0,
        },
        styleOverrides: {
          root: {
            backgroundImage: 'none',
          },
        },
      },
      MuiCard: {
        defaultProps: {
          elevation: 0,
        },
        styleOverrides: {
          root: {
            boxShadow: 'none',
            border: `1px solid ${tokens.divider}`,
            borderRadius: 10,
          },
        },
      },
      // Ô nhập liệu: giữ đúng độ dày viền / bo góc / màu focus của form cũ.
      MuiOutlinedInput: {
        styleOverrides: {
          root: {
            borderRadius: 8,
            backgroundColor: tokens.backgroundPaper,
            fontFamily: 'inherit',
            fontSize: '0.9rem',
            '& .MuiOutlinedInput-notchedOutline': {
              borderColor: tokens.divider,
            },
            '&:hover .MuiOutlinedInput-notchedOutline': {
              borderColor: tokens.inputHoverBorder,
            },
            '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
              borderColor: isDark ? '#FFFFFF' : '#2B96C0',
              borderWidth: 1,
              boxShadow: tokens.primaryFocusShadow,
            },
            '&.Mui-disabled': {
              backgroundColor: tokens.inputDisabledBg,
            },
          },
          input: {
            padding: '8px 11px',
          },
          sizeSmall: {
            fontSize: '0.86rem',
          },
        },
      },
      MuiInputLabel: {
        styleOverrides: {
          root: {
            fontFamily: 'inherit',
            fontSize: '0.86rem',
            fontWeight: 600,
            color: tokens.textSecondary,
            '&.Mui-focused': {
              color: isDark ? '#FFFFFF' : '#2B96C0',
            },
          },
        },
      },
      MuiFormHelperText: {
        styleOverrides: {
          root: {
            fontFamily: 'inherit',
            fontSize: '0.74rem',
            marginLeft: 2,
          },
        },
      },
      MuiSelect: {
        styleOverrides: {
          select: {
            padding: '8px 11px',
            fontSize: '0.88rem',
          },
          icon: {
            color: tokens.textSecondary,
          },
        },
      },
      MuiMenuItem: {
        styleOverrides: {
          root: {
            fontFamily: 'inherit',
            fontSize: '0.86rem',
          },
        },
      },
      MuiTooltip: {
        styleOverrides: {
          tooltip: {
            fontFamily: 'inherit',
            fontSize: '0.74rem',
            fontWeight: 500,
            backgroundColor: tokens.tooltipBg,
            padding: '5px 9px',
            borderRadius: 6,
          },
        },
      },
      MuiSnackbar: {
        styleOverrides: {
          root: {
            fontFamily: 'inherit',
          },
        },
      },
      MuiAlert: {
        styleOverrides: {
          root: {
            fontFamily: 'inherit',
            fontSize: '0.84rem',
            borderRadius: 8,
          },
        },
      },
      MuiTabs: {
        styleOverrides: {
          indicator: {
            height: 3,
          },
        },
      },
      MuiTab: {
        styleOverrides: {
          root: {
            textTransform: 'none',
            fontWeight: 600,
            fontSize: '0.86rem',
          },
        },
      },
    },
  });
}

/** Theme sáng mặc định (giữ tương thích cho nơi chỉ cần theme tĩnh). */
export const appTheme = createAppTheme('light');
