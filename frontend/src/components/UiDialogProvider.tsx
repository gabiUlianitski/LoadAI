import { translateHebrew } from '../i18n/domTranslator';
import { useEffect, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Snackbar, TextField, Typography } from '@mui/material';

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmColor?: 'primary' | 'error' | 'warning' | 'secondary';
}

export interface PromptOptions {
  title?: string;
  message?: string;
  label?: string;
  placeholder?: string;
  defaultValue?: string;
  confirmLabel?: string;
}

type ToastSeverity = 'success' | 'error' | 'warning' | 'info';

let _showToast: (msg: string, severity?: ToastSeverity) => void = () => {};
let _confirmDialog: (opts: ConfirmOptions | string) => Promise<boolean> = async () => false;
let _promptDialog: (opts: PromptOptions | string, defaultValue?: string) => Promise<string | null> = async () => null;

export function showToast(message: string, severity: ToastSeverity = 'info') {
  _showToast(message, severity);
}

export function confirmDialog(options: ConfirmOptions | string): Promise<boolean> {
  return _confirmDialog(options);
}

export function promptDialog(options: PromptOptions | string, defaultValue = ''): Promise<string | null> {
  return _promptDialog(options, defaultValue);
}

export function UiDialogProvider() {
  const [toast, setToast] = useState<{ message: string; severity: ToastSeverity } | null>(null);
  const [confirmState, setConfirmState] = useState<{ opts: ConfirmOptions; resolve: (v: boolean) => void } | null>(null);
  const [promptState, setPromptState] = useState<{ opts: PromptOptions; value: string; resolve: (v: string | null) => void } | null>(null);

  useEffect(() => {
    _showToast = (message, severity = 'info') => {
      const lower = message.toLowerCase();
      const autoSeverity: ToastSeverity =
        severity !== 'info'
          ? severity
          : lower.includes('success') || lower.includes('saved') || lower.includes('נשמר')
          ? 'success'
          : lower.includes('fail') || lower.includes('error') || lower.includes('שגיאה')
          ? 'error'
          : lower.includes('please') || lower.includes('select') || lower.includes('אין') || lower.includes('נא')
          ? 'warning'
          : 'info';
      const isHe = document.documentElement.lang === 'he'; setToast({ message: isHe ? message : translateHebrew(message), severity: autoSeverity });
    };

    _confirmDialog = (options) =>
      new Promise<boolean>((resolve) => {
        const isHe = document.documentElement.lang === 'he'; const raw: ConfirmOptions = typeof options === 'string' ? { message: options } : options; const opts: ConfirmOptions = { ...raw, message: isHe ? raw.message : translateHebrew(raw.message), title: raw.title && !isHe ? translateHebrew(raw.title) : raw.title };
        setConfirmState({ opts, resolve });
      });

    _promptDialog = (options, defaultValue = '') =>
      new Promise<string | null>((resolve) => {
        const isHe = document.documentElement.lang === 'he'; const raw: PromptOptions = typeof options === 'string' ? { title: options, defaultValue } : options; const opts: PromptOptions = { ...raw, title: raw.title && !isHe ? translateHebrew(raw.title) : raw.title };
        setPromptState({ opts, value: opts.defaultValue ?? defaultValue, resolve });
      });
  }, []);

  const closeConfirm = (result: boolean) => {
    if (confirmState) {
      confirmState.resolve(result);
      setConfirmState(null);
    }
  };

  const closePrompt = (result: string | null) => {
    if (promptState) {
      promptState.resolve(result);
      setPromptState(null);
    }
  };

  return (
    <>
      <Dialog open={Boolean(confirmState)} onClose={() => closeConfirm(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>
          {confirmState?.opts.title || 'Confirm Action'}
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            {confirmState?.opts.message}
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => closeConfirm(false)}>{confirmState?.opts.cancelLabel || 'Cancel'}</Button>
          <Button
            variant="contained"
            color={confirmState?.opts.confirmColor || 'error'}
            onClick={() => closeConfirm(true)}
          >
            {confirmState?.opts.confirmLabel || 'Confirm'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(promptState)} onClose={() => closePrompt(null)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>
          {promptState?.opts.title || 'Enter Value'}
        </DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, pt: '12px !important' }}>
          {promptState?.opts.message && (
            <Typography variant="body2" color="text.secondary">
              {promptState.opts.message}
            </Typography>
          )}
          <TextField
            label={promptState?.opts.label || 'Name'}
            placeholder={promptState?.opts.placeholder}
            size="small"
            fullWidth
            autoFocus
            value={promptState?.value ?? ''}
            onChange={(e) => setPromptState((prev) => (prev ? { ...prev, value: e.target.value } : null))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && promptState?.value.trim()) {
                closePrompt(promptState.value);
              }
            }}
          />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => closePrompt(null)}>Cancel</Button>
          <Button
            variant="contained"
            sx={{ bgcolor: '#6366f1' }}
            disabled={!promptState?.value.trim()}
            onClick={() => closePrompt(promptState?.value ?? '')}
          >
            {promptState?.opts.confirmLabel || 'Save'}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={Boolean(toast)}
        autoHideDuration={3800}
        onClose={() => setToast(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        {toast ? (
          <Alert severity={toast.severity} onClose={() => setToast(null)} variant="filled" sx={{ width: '100%' }}>
            {toast.message}
          </Alert>
        ) : undefined}
      </Snackbar>
    </>
  );
}
