import { createTheme } from '@mui/material/styles';
import type { Direction } from './contexts/LabelsContext';

/** MUI theme for the given text direction (one instance per direction). */
export function createAppTheme(direction: Direction) {
  return createTheme({
    direction,
    palette: {
      mode: 'light',
      primary: { main: '#1976d2', light: '#42a5f5', dark: '#1565c0' },
      secondary: { main: '#9c27b0', light: '#ba68c8', dark: '#7b1fa2' },
      success: { main: '#2e7d32' },
      error: { main: '#d32f2f' },
      background: { default: '#f5f5f5', paper: '#ffffff' },
    },
    typography: {
      fontFamily: '"Roboto", "Heebo", "Arial", sans-serif',
      h4: { fontWeight: 600 },
      h5: { fontWeight: 600 },
      h6: { fontWeight: 600 },
    },
    shape: { borderRadius: 8 },
    components: {
      MuiButton: {
        styleOverrides: { root: { textTransform: 'none', fontWeight: 500 } },
      },
      MuiCard: {
        styleOverrides: { root: { boxShadow: '0 2px 8px rgba(0,0,0,0.08)' } },
      },
    },
  });
}
