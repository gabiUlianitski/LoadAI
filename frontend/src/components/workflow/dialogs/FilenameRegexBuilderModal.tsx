import React, { useEffect, useState } from 'react';
import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material';
import { AutoFixHigh, Close } from '@mui/icons-material';
import { API_BASE_URL } from '../../../config';

export function analyzeFilenameSuggestions(rawName: string) {
  const clean = (rawName || '').trim().split(/[\\/]/).pop() || '';
  if (!clean) return [];
  const dotIdx = clean.lastIndexOf('.');
  const stem = dotIdx > 0 ? clean.slice(0, dotIdx) : clean;
  const ext = dotIdx > 0 ? clean.slice(dotIdx) : '';
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const extRx = ext ? esc(ext) : '';
  const tokenRx = /([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}|\d{4}-\d{2}-\d{2}|\d{4}_\d{2}_\d{2}|\d{8}|\d+|[^0-9a-fA-F]+|[0-9a-fA-F]+)/g;
  const parts = stem.match(tokenRx) || [stem];
  const smartStem = parts.map((part) => {
    if (/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(part)) return '[0-9a-fA-F-]{36}';
    if (/^\d{4}-\d{2}-\d{2}$/.test(part)) return '\\d{4}-\\d{2}-\\d{2}';
    if (/^\d{4}_\d{2}_\d{2}$/.test(part)) return '\\d{4}_\\d{2}_\\d{2}';
    if (/^\d{8}$/.test(part)) return '\\d{8}';
    if (/^\d+$/.test(part)) return '\\d+';
    return esc(part);
  }).join('');
  const prefixMatch = stem.match(/^([A-Za-z_-]+)/);
  const prefix = prefixMatch ? prefixMatch[1] : '';
  const out = [{ label: 'Smart Structure Match', desc: 'Dynamic dates & numbers with exact separators', pattern: `^${smartStem}${extRx}$` }];
  if (prefix && prefix !== stem) out.push({ label: `Prefix "${prefix}*" + Extension`, desc: `Starts with "${prefix}"${ext ? ` ending in ${ext}` : ''}`, pattern: `^${esc(prefix)}.*${extRx}$` });
  if (ext) out.push({ label: `Any *${ext} File`, desc: `All files with ${ext} extension`, pattern: `^.+${extRx}$` });
  out.push({ label: 'Exact Filename Only', desc: 'Matches this exact filename strictly', pattern: `^${esc(clean)}$` });
  return out;
}

interface Props {
  open: boolean;
  onClose: () => void;
  initialValue?: string;
  defaultSample?: string;
  availableFiles?: string[];
  folderPath?: string;
  connectorId?: string;
  prefixTag?: 're:' | 'regex:';
  applyLabel?: string;
  onApply: (formattedPattern: string, rawRegex: string) => void;
}

export default function FilenameRegexBuilderModal({
  open, onClose, initialValue = '', defaultSample = '', availableFiles = [], folderPath = '', connectorId = '',
  prefixTag = 're:', applyLabel = 'Apply Regex to File Pattern', onApply,
}: Props) {
  const [sampleFilename, setSampleFilename] = useState(defaultSample);
  const [customRegex, setCustomRegex] = useState('');
  const [scannedFiles, setScannedFiles] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    const raw = String(initialValue || '').trim();
    const leaf = raw.split(/[\\/]/).pop() || '';
    const stripped = leaf.replace(/^(re:|regex:)/i, '');
    const isMask = leaf.startsWith('re:') || leaf.startsWith('regex:') || leaf.startsWith('^') || leaf.includes('*');
    const sample = !isMask && leaf.includes('.') ? leaf : defaultSample;
    const rx = (leaf.startsWith('re:') || leaf.startsWith('regex:') || leaf.startsWith('^')) ? stripped : (sample ? (analyzeFilenameSuggestions(sample)[0]?.pattern || '') : '');
    setSampleFilename(sample);
    setCustomRegex(rx);
    const dirToScan = String(folderPath || (raw.includes('/') || raw.includes('\\') ? raw.replace(/[\\/][^\\/]+$/, '') : '')).trim();
    const url = connectorId
      ? `${API_BASE_URL}/api/filesystem/connector-files/${encodeURIComponent(connectorId)}`
      : (dirToScan ? `${API_BASE_URL}/api/filesystem/browse?path=${encodeURIComponent(dirToScan)}` : '');
    if (url) {
      fetch(url)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d && Array.isArray(d.files)) {
            setScannedFiles(d.files.map((f: any) => (typeof f === 'string' ? f : String(f?.name || ''))).filter(Boolean));
          }
        })
        .catch(() => {});
    } else {
      setScannedFiles([]);
    }
  }, [open, initialValue, defaultSample, folderPath, connectorId]);

  const handleApply = () => {
    const rx = customRegex.trim();
    if (!rx) return;
    onApply(`${prefixTag}${rx}`, rx);
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth BackdropProps={{ sx: { backdropFilter: 'blur(6px)', bgcolor: 'rgba(2,6,23,0.72)' } }} PaperProps={{ sx: { bgcolor: '#0b1120', backgroundImage: 'radial-gradient(circle at top right, rgba(139,92,246,0.16), transparent 45%), radial-gradient(circle at bottom left, rgba(56,189,248,0.08), transparent 45%)', color: '#f8fafc', border: '1px solid rgba(139,92,246,0.38)', borderRadius: 3.5, boxShadow: '0 25px 60px -12px rgba(0,0,0,0.75)' } }}>
      <DialogTitle sx={{ px: 3, py: 2, borderBottom: '1px solid rgba(148,163,184,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', bgcolor: 'rgba(15,23,42,0.65)' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Box sx={{ width: 36, height: 36, borderRadius: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(135deg, #6366f1 0%, #a855f7 100%)', boxShadow: '0 6px 18px rgba(139,92,246,0.45)' }}><AutoFixHigh sx={{ color: '#fff', fontSize: 19 }} /></Box>
          <Box>
            <Typography sx={{ fontSize: 15.5, fontWeight: 700, color: '#f8fafc' }}>Smart Filename Analyzer &amp; Regex Studio</Typography>
            <Typography sx={{ fontSize: 11.5, color: '#94a3b8' }}>Auto-detect dates, sequences, and extensions from a sample filename</Typography>
          </Box>
        </Box>
        <Button size="small" onClick={onClose} sx={{ minWidth: 30, width: 30, height: 30, color: '#94a3b8' }}><Close sx={{ fontSize: 18 }} /></Button>
      </DialogTitle>
      <DialogContent sx={{ p: 3, display: 'flex', flexDirection: 'column', gap: 2.25 }}>
        <Box sx={{ p: 2, borderRadius: 2.5, bgcolor: 'rgba(15,23,42,0.72)', border: '1px solid rgba(148,163,184,0.14)' }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
            <Typography sx={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#a78bfa' }}>Step 1 - Sample Filename Input</Typography>
            <Chip label="Live Detection" size="small" sx={{ height: 20, fontSize: 10.5, bgcolor: 'rgba(16,185,129,0.14)', color: '#34d399', border: '1px solid rgba(16,185,129,0.3)' }} />
          </Box>
          <TextField fullWidth size="small" value={sampleFilename} onChange={(e) => { const v = e.target.value; setSampleFilename(v); const f = analyzeFilenameSuggestions(v)[0]; if (f) setCustomRegex(f.pattern); }} placeholder="e.g. invoice_2026-12-22_1.json" sx={{ '& .MuiOutlinedInput-root': { bgcolor: 'rgba(2,6,23,0.75)', color: '#f8fafc', fontFamily: 'monospace', fontSize: 13.5, borderRadius: 2 } }} />
        </Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.25 }}>
          {analyzeFilenameSuggestions(sampleFilename).map((sug) => {
            const active = customRegex === sug.pattern;
            return (
              <Box key={sug.label} onClick={() => setCustomRegex(sug.pattern)} sx={{ p: 1.5, borderRadius: 2.25, cursor: 'pointer', border: '1px solid', borderColor: active ? '#8b5cf6' : 'rgba(148,163,184,0.16)', bgcolor: active ? 'rgba(139,92,246,0.16)' : 'rgba(15,23,42,0.55)', boxShadow: active ? '0 0 0 1px rgba(139,92,246,0.45)' : 'none', '&:hover': { borderColor: '#8b5cf6' } }}>
                <Typography sx={{ fontSize: 12.5, fontWeight: 700, color: active ? '#fff' : '#e2e8f0', mb: 0.35 }}>{sug.label}</Typography>
                <Typography sx={{ fontSize: 11, color: '#94a3b8', mb: 0.75 }}>{sug.desc}</Typography>
                <Box sx={{ px: 1, py: 0.4, borderRadius: 1.25, bgcolor: 'rgba(2,6,23,0.85)', fontFamily: 'monospace', fontSize: 11.5, color: '#c4b5fd', overflowX: 'auto' }}>{sug.pattern}</Box>
              </Box>
            );
          })}
        </Box>
        <Box sx={{ p: 2, borderRadius: 2.5, bgcolor: 'rgba(15,23,42,0.72)', border: '1px solid rgba(148,163,184,0.14)' }}>
          <Typography sx={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#38bdf8', mb: 1 }}>Step 3 - Expression Editor &amp; Live Verification</Typography>
          <TextField fullWidth size="small" value={customRegex} onChange={(e) => setCustomRegex(e.target.value)} sx={{ '& .MuiOutlinedInput-root': { bgcolor: 'rgba(2,6,23,0.85)', color: '#c4b5fd', fontFamily: 'monospace', fontSize: 13.5, borderRadius: 2 } }} />
          {(() => {
            const rxStr = customRegex.trim();
            if (!rxStr) return null;
            try {
              const rx = new RegExp(rxStr);
              const allFiles = Array.from(new Set([...(availableFiles || []), ...scannedFiles]));
              const leafList = allFiles.map((f) => String(f || '').split(/[\\/]/).pop() || '').filter(Boolean);
              const matchedFiles = leafList.filter((fn) => rx.test(fn));
              const sampleOk = sampleFilename.trim() ? rx.test(sampleFilename.trim()) : matchedFiles.length > 0;
              return (
                <Box sx={{ mt: 1.25 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
                    <Typography sx={{ fontSize: 12, color: sampleOk ? '#34d399' : '#fca5a5', fontWeight: 600 }}>
                      {sampleFilename.trim()
                        ? (sampleOk ? `MATCH: Matches sample "${sampleFilename.trim()}"` : `NO MATCH: Does not match "${sampleFilename.trim()}"`)
                        : (matchedFiles.length > 0 ? 'MATCH: Pattern matches folder files' : 'NO MATCH')}
                    </Typography>
                    {leafList.length > 0 && (
                      <Chip
                        size="small"
                        label={`Matches ${matchedFiles.length} of ${leafList.length} files in folder`}
                        sx={{
                          height: 21, fontSize: 11, fontWeight: 700,
                          bgcolor: matchedFiles.length > 0 ? 'rgba(16,185,129,0.16)' : 'rgba(239,68,68,0.14)',
                          color: matchedFiles.length > 0 ? '#34d399' : '#fca5a5',
                          border: `1px solid ${matchedFiles.length > 0 ? 'rgba(52,211,153,0.4)' : 'rgba(248,113,113,0.35)'}`,
                        }}
                      />
                    )}
                  </Box>
                  {matchedFiles.length > 0 && (
                    <Box sx={{ mt: 1, p: 1, borderRadius: 1.5, bgcolor: 'rgba(2,6,23,0.72)', border: '1px solid rgba(52,211,153,0.25)', maxHeight: 110, overflowY: 'auto', display: 'flex', flexWrap: 'wrap', gap: 0.6 }}>
                      {matchedFiles.map((mf) => (
                        <Chip
                          key={mf}
                          size="small"
                          label={mf}
                          sx={{ height: 21, fontSize: 11, fontFamily: 'monospace', bgcolor: 'rgba(16,185,129,0.14)', color: '#6ee7b7', border: '1px solid rgba(52,211,153,0.35)' }}
                        />
                      ))}
                    </Box>
                  )}
                </Box>
              );
            } catch (err: any) {
              return <Typography sx={{ mt: 1, fontSize: 11.5, color: '#f87171' }}>Invalid regex: {err?.message}</Typography>;
            }
          })()}
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2, borderTop: '1px solid rgba(148,163,184,0.12)', bgcolor: 'rgba(15,23,42,0.65)', justifyContent: 'space-between' }}>
        <Typography sx={{ fontSize: 11.5, color: '#64748b' }}>Applies as <code style={{ color: '#a78bfa' }}>{prefixTag}...</code> on your source file filter</Typography>
        <Stack direction="row" spacing={1.25}>
          <Button size="small" onClick={onClose} sx={{ color: '#94a3b8', textTransform: 'none', px: 2 }}>Cancel</Button>
          <Button size="small" variant="contained" onClick={handleApply} disabled={!customRegex.trim()} sx={{ background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)', boxShadow: '0 6px 18px rgba(99,102,241,0.4)', textTransform: 'none', fontWeight: 600, px: 2.5, borderRadius: 1.75 }}>{applyLabel}</Button>
        </Stack>
      </DialogActions>
    </Dialog>
  );
}
