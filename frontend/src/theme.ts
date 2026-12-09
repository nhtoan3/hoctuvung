import { createTheme } from '@mui/material/styles';

/**
 * Theme MUI bám theo bảng màu / bo góc / typography hiện có của app
 * (xem các biến CSS trong `index.css`) để việc chuyển dần sang MUI
 * không làm thay đổi giao diện.
 */
export const appTheme = createTheme({
  palette: {
    primary: {
      main: '#316A70',
      light: '#3A7E85',
      dark: '#28575C',
      contrastText: '#FFFFFF',
    },
    secondary: {
      main: '#3A7E85',
      contrastText: '#FFFFFF',
    },
    error: {
      main: '#922B21',
      light: '#FADBD8',
      dark: '#7B241C',
      contrastText: '#FFFFFF',
    },
    success: {
      main: '#1E8449',
      light: '#D4EFDF',
      dark: '#186A3B',
    },
    warning: {
      main: '#9A7D0A',
      light: '#FCF3CF',
      dark: '#7D6608',
    },
    background: {
      default: '#F6F8F9',
      paper: '#FFFFFF',
    },
    text: {
      primary: '#1C2833',
      secondary: '#566573',
    },
    divider: '#DCE3E6',
  },
  shape: {
    borderRadius: 6,
  },
  typography: {
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
    button: {
      textTransform: 'none',
      fontWeight: 500,
      fontSize: '0.84rem',
    },
  },
  components: {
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
          borderColor: '#DCE3E6',
          backgroundColor: '#FFFFFF',
          color: '#1C2833',
          '&:hover': {
            borderColor: '#3A7E85',
            backgroundColor: '#EBF3F3',
          },
        },
        contained: {
          backgroundColor: '#316A70',
          '&:hover': {
            backgroundColor: '#3A7E85',
          },
        },
        text: {
          '&:hover': {
            backgroundColor: '#EBF3F3',
          },
        },
      },
      variants: [
        {
          props: { variant: 'outlined', color: 'error' },
          style: {
            color: '#922B21',
            borderColor: '#F1948A',
            backgroundColor: '#FFF5F5',
            '&:hover': {
              borderColor: '#922B21',
              backgroundColor: '#FADBD8',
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
          color: '#566573',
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
          borderBottom: '1px solid #DCE3E6',
          padding: '10px 12px',
          fontSize: '0.94rem',
        },
        head: {
          backgroundColor: '#316A70',
          color: '#FFFFFF',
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
          border: '1px solid #DCE3E6',
          borderTop: '4px solid #316A70',
          backgroundImage: 'none',
          boxShadow: '0 18px 40px rgba(0, 0, 0, 0.22)',
        },
      },
    },
    // Ô nhập liệu: giữ đúng độ dày viền / bo góc / màu focus của form cũ.
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          borderRadius: 8,
          backgroundColor: '#FFFFFF',
          fontFamily: 'inherit',
          fontSize: '0.9rem',
          '& .MuiOutlinedInput-notchedOutline': {
            borderColor: '#DCE3E6',
          },
          '&:hover .MuiOutlinedInput-notchedOutline': {
            borderColor: '#A9BFC4',
          },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
            borderColor: '#316A70',
            borderWidth: 1,
            boxShadow: '0 0 0 3px rgba(49, 106, 112, 0.12)',
          },
          '&.Mui-disabled': {
            backgroundColor: '#F6F8F9',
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
          color: '#566573',
          '&.Mui-focused': {
            color: '#316A70',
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
          color: '#566573',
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
          backgroundColor: '#1C2833',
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
