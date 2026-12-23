import React, { useEffect, useState } from 'react';
import {
  Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  IconButton, MenuItem, Select, Tab, Tabs, TextField, Typography,
} from '@mui/material';
import { AccountTree, Check, ChevronRight, Close, ContentPaste, ExpandMore, FolderOpen, PlayArrow } from '@mui/icons-material';
import { API_BASE_URL } from '../../../config';

interface Candidate { path: string; label: string; count: number; kind: string; keys: string[]; }
interface Props {
  open: boolean;
  onClose: () => void;
  connectorId: string;
  fileName: string;
  jsonParser: string;
  initialPath: string;
  onApply: (path: string, sampleRecords: Record<string, any>[]) => void;
}

function JsonTreeNode({ name, value, path, selectedPath, onSelect, depth = 0 }: {
  name: string; value: any; path: string; selectedPath: string; onSelect: (p: string, isRawExpr?: boolean, fallbackPath?: string) => void; depth?: number;
}) {
  const [open, setOpen] = useState(depth < 2);
  const isArr = Array.isArray(value);
  const isObj = value !== null && typeof value === 'object' && !isArr;
  const isSelected = selectedPath === path;

  if (!isArr && !isObj) {
    const isArrayElem = /^\[\d+\]$/.test(name);
    const parentRecordPath = path.includes('.') ? path.slice(0, path.lastIndexOf('.')) : '';
    const filterExpr = isArrayElem
      ? `$[${JSON.stringify(value)} in ${path}]`
      : `$[${path} = ${JSON.stringify(value)}]`;
    return (
      <Box
        onClick={() => onSelect(filterExpr, true, parentRecordPath)}
        title={`Click to filter records by ${filterExpr}`}
        sx={{
          pl: depth * 2 + 2.5, py: 0.3, px: 1, borderRadius: 1, cursor: 'pointer',
          display: 'flex', alignItems: 'center', gap: 1, fontFamily: 'monospace', fontSize: 13,
          '&:hover': { bgcolor: 'rgba(16, 185, 129, 0.16)' },
        }}
      >
        <Typography sx={{ color: '#93c5fd', fontSize: 13, fontWeight: 600, fontFamily: 'monospace' }}>{name}:</Typography>
        <Typography sx={{ color: typeof value === 'number' ? '#fcd34d' : typeof value === 'boolean' ? '#f472b6' : '#6ee7b7', fontSize: 13, fontWeight: 500, fontFamily: 'monospace', wordBreak: 'break-all' }}>
          {JSON.stringify(value)}
        </Typography>
      </Box>
    );
  }

  const entries = isArr ? value.slice(0, 3).map((v: any, i: number) => [String(i), v]) : Object.entries(value);
  return (
    <Box>
      <Box
        onClick={() => onSelect(path)}
        sx={{
          pl: depth * 2, py: 0.4, px: 1, borderRadius: 1, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 0.5,
          bgcolor: isSelected ? 'rgba(99, 102, 241, 0.28)' : 'transparent',
          border: isSelected ? '1px solid #6366f1' : '1px solid transparent',
          '&:hover': { bgcolor: 'rgba(99, 102, 241, 0.14)' },
        }}
      >
        <IconButton size="small" onClick={(e) => { e.stopPropagation(); setOpen(!open); }} sx={{ p: 0.25, color: '#94a3b8' }}>
          {open ? <ExpandMore fontSize="small" /> : <ChevronRight fontSize="small" />}
        </IconButton>
        <Typography sx={{ fontSize: 13.5, fontWeight: 600, color: '#f8fafc', fontFamily: 'monospace' }}>{name || '$ (root)'}</Typography>
        <Chip size="small" label={isArr ? `[${value.length} items]` : `{${Object.keys(value).length} keys}`} sx={{ height: 18, fontSize: 10.5, bgcolor: '#252540', color: isArr ? '#a5b4fc' : '#cbd5e1' }} />
      </Box>
      {open && entries.map(([k, v]: [string, any]) => (
        <JsonTreeNode
          key={k}
          name={isArr ? `[${k}]` : k}
          value={v}
          path={isArr ? path : (path ? `${path}.${k}` : k)}
          selectedPath={selectedPath}
          onSelect={onSelect}
          depth={depth + 1}
        />
      ))}
    </Box>
  );
}

export default function JsonPathBuilderModal({ open, onClose, connectorId, fileName, jsonParser, initialPath, onApply }: Props) {
  const [sampleMode, setSampleMode] = useState<'file' | 'paste'>('file');
  const [selectedFile, setSelectedFile] = useState(fileName || '');
  const [availableFiles, setAvailableFiles] = useState<string[]>([]);
  const [pastedJson, setPastedJson] = useState('');
  const [expr, setExpr] = useState(initialPath || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [resolvedFile, setResolvedFile] = useState('');
  const [rawSample, setRawSample] = useState<any>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [records, setRecords] = useState<Record<string, any>[]>([]);

  const fetchStructure = async (targetExpr: string, modeOverride?: 'file' | 'paste', fileOverride?: string) => {
    const activeMode = modeOverride || sampleMode;
    const activeFile = fileOverride !== undefined ? fileOverride : selectedFile;
    if (activeMode === 'paste' && !pastedJson.trim()) {
      setError('Paste a JSON sample first, then click Load & Parse Sample.');
      return;
    }
    if (!connectorId && activeMode === 'file') return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/api/filesystem/json-structure/${encodeURIComponent(connectorId || 'paste')}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          file_name: activeMode === 'file' ? activeFile : '',
          json_parser: jsonParser || 'auto',
          root_path: targetExpr,
          sample_json: activeMode === 'paste' ? pastedJson : '',
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to inspect JSON structure');
      }
      const data = await res.json();
      setResolvedFile(data.file_name || '');
      if (Array.isArray(data.available_files) && data.available_files.length > 0) {
        setAvailableFiles(data.available_files);
        if (!activeFile && data.file_name && data.available_files.includes(data.file_name)) {
          setSelectedFile(data.file_name);
        }
      }
      setRawSample(data.raw_sample);
      setCandidates(data.candidates || []);
      setRecords(data.records || []);
    } catch (e: any) {
      setError(e.message || 'Unable to load JSON structure');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      setExpr(initialPath || '');
      setSelectedFile(fileName || '');
      if (sampleMode === 'file') fetchStructure(initialPath || '', 'file', fileName || '');
    }
  }, [open]);

  const handleSelectCandidate = (rawPath: string, isRawExpr = false, fallbackPath = '') => {
    let formatted = '';
    if (isRawExpr && jsonParser === 'jsonata') {
      formatted = rawPath;
    } else {
      const base = isRawExpr ? fallbackPath : rawPath;
      if (jsonParser === 'ijson') {
        formatted = base ? `${base}.item` : 'item';
      } else {
        formatted = base || '$';
      }
    }
    setExpr(formatted);
    fetchStructure(formatted);
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth PaperProps={{ sx: { bgcolor: '#141424', color: '#f8fafc', border: '1px solid #3a3a5a', height: '86vh' } }}>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', bgcolor: '#1a1a2e', borderBottom: '1px solid #2d2d4a', py: 1.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <AccountTree sx={{ color: '#a5b4fc' }} />
          <Typography sx={{ fontSize: 16, fontWeight: 600 }}>Visual JSON Path &amp; Query Builder</Typography>
          {resolvedFile && <Chip size="small" label={resolvedFile} sx={{ bgcolor: '#252540', color: '#6ee7b7' }} />}
          <Chip size="small" label={`Engine: ${jsonParser}`} sx={{ bgcolor: '#252540', color: '#c4b5fd' }} />
        </Box>
        <IconButton onClick={onClose} size="small" sx={{ color: '#94a3b8' }}><Close /></IconButton>
      </DialogTitle>

      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.75, pt: 1.5 }}>
        <Box sx={{ bgcolor: '#1a1a2e', borderRadius: 1.5, border: '1px solid #2d2d4a', p: 1.25 }}>
          <Tabs value={sampleMode} onChange={(_, v) => setSampleMode(v)} sx={{ minHeight: 34, mb: 1, '& .MuiTab-root': { minHeight: 34, py: 0.5, textTransform: 'none', color: '#94a3b8' }, '& .Mui-selected': { color: '#a5b4fc' } }}>
            <Tab value="file" icon={<FolderOpen sx={{ fontSize: 16 }} />} iconPosition="start" label="Load Sample from File" />
            <Tab value="paste" icon={<ContentPaste sx={{ fontSize: 16 }} />} iconPosition="start" label="Paste Sample JSON" />
          </Tabs>

          {sampleMode === 'file' ? (
            <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap' }}>
              {availableFiles.length > 0 ? (
                <Select size="small" value={selectedFile} onChange={(e) => setSelectedFile(String(e.target.value))} sx={{ minWidth: 260, bgcolor: '#252540', color: '#fff', '& .MuiOutlinedInput-notchedOutline': { borderColor: '#3a3a5a' } }}>
                  {availableFiles.map((f) => <MenuItem key={f} value={f}>{f}</MenuItem>)}
                </Select>
              ) : (
                <TextField size="small" placeholder="Sample file name (e.g. customer_order.json)" value={selectedFile} onChange={(e) => setSelectedFile(e.target.value)} sx={{ minWidth: 280, '& .MuiOutlinedInput-root': { bgcolor: '#252540', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } } }} />
              )}
              <Button variant="contained" size="small" startIcon={<FolderOpen />} onClick={() => fetchStructure(expr, 'file', selectedFile)} sx={{ bgcolor: '#4f46e5', '&:hover': { bgcolor: '#4338ca' }, textTransform: 'none' }}>
                Bring Sample
              </Button>
            </Box>
          ) : (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
              <TextField fullWidth multiline minRows={3} maxRows={5} size="small" placeholder='Paste raw JSON, JSON5, or multi-object JSON here (e.g. {"orders": [{"id": 1, "total": 50}]})' value={pastedJson} onChange={(e) => setPastedJson(e.target.value)} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#141424', color: '#fff', fontFamily: 'monospace', fontSize: 13.5, lineHeight: 1.5, '& fieldset': { borderColor: '#3a3a5a' } } }} />
              <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Button variant="contained" size="small" startIcon={<PlayArrow />} onClick={() => fetchStructure(expr, 'paste')} sx={{ bgcolor: '#4f46e5', '&:hover': { bgcolor: '#4338ca' }, textTransform: 'none' }}>
                  Parse Pasted Sample
                </Button>
              </Box>
            </Box>
          )}
        </Box>

        {candidates.length > 0 && (
          <Box sx={{ p: 1.25, bgcolor: '#1a1a2e', borderRadius: 1.5, border: '1px solid #2d2d4a' }}>
            <Typography sx={{ fontSize: 12.5, color: '#cbd5e1', mb: 0.75, fontWeight: 600 }}>DETECTED RECORD CONTAINERS (CLICK TO SELECT)</Typography>
            <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
              {candidates.map((c, idx) => (
                <Chip key={idx} clickable onClick={() => handleSelectCandidate(c.path)} label={`${c.label} (${c.count})`} sx={{ bgcolor: (expr === c.path || expr === `${c.path}.item`) ? '#4f46e5' : '#252540', color: '#f8fafc', fontFamily: 'monospace', fontSize: 12 }} />
              ))}
            </Box>
          </Box>
        )}

        <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}>
          <TextField fullWidth size="small" label={jsonParser === 'jsonata' ? 'JSONata Expression' : jsonParser === 'ijson' ? 'ijson Stream Prefix' : 'JSON Root Path'} placeholder={jsonParser === 'jsonata' ? 'e.g. orders[total > 0]' : 'Leave empty for root or click a node below'} value={expr} onChange={(e) => setExpr(e.target.value)} sx={{ '& .MuiInputLabel-root': { color: '#cbd5e1', fontSize: 13.5, fontWeight: 500 }, '& .MuiInputLabel-root.Mui-focused': { color: '#a5b4fc' }, '& .MuiOutlinedInput-root': { bgcolor: '#252540', color: '#f8fafc', fontFamily: 'monospace', fontSize: 13.5, '& fieldset': { borderColor: '#4b5563' }, '&:hover fieldset': { borderColor: '#6366f1' } } }} />
          <Button variant="outlined" startIcon={<PlayArrow />} onClick={() => fetchStructure(expr)} sx={{ borderColor: '#6366f1', color: '#a5b4fc', textTransform: 'none', whiteSpace: 'nowrap' }}>Test Path</Button>
        </Box>

        {jsonParser === 'jsonata' && (
          <Typography sx={{ fontSize: 12, color: '#a5b4fc', fontFamily: 'monospace' }}>
            Tip: Click any value in the tree to auto-build a filter ? e.g. <strong>$["vip" in tags]</strong> or <strong>$[settings.language = "he"]</strong>
          </Typography>
        )}
        {error && <Typography sx={{ color: '#f87171', fontSize: 13 }}>{error}</Typography>}

        {loading ? (
          <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1.5 }}><CircularProgress size={22} /> <Typography>Inspecting JSON sample...</Typography></Box>
        ) : (
          <Box sx={{ flex: 1, display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 2, minHeight: 0 }}>
            <Box sx={{ p: 1.5, bgcolor: '#1a1a2e', borderRadius: 1.5, border: '1px solid #2d2d4a', overflowY: 'auto' }}>
              <Typography sx={{ fontSize: 12.5, color: '#cbd5e1', mb: 1, fontWeight: 600 }}>JSON STRUCTURE TREE (CLICK ANY NODE)</Typography>
              {rawSample !== null ? <JsonTreeNode name="$" value={rawSample} path="" selectedPath={expr} onSelect={handleSelectCandidate} /> : <Typography sx={{ fontSize: 12.5, color: '#64748b' }}>Bring or paste a JSON sample above to explore its tree.</Typography>}
            </Box>
            <Box sx={{ p: 1.5, bgcolor: '#1a1a2e', borderRadius: 1.5, border: '1px solid #2d2d4a', overflowY: 'auto' }}>
              <Typography sx={{ fontSize: 12.5, color: '#6ee7b7', mb: 1, fontWeight: 600 }}>EXTRACTED RECORDS PREVIEW ({records.length} ROWS)</Typography>
              {records.length === 0 ? <Typography sx={{ fontSize: 12.5, color: '#94a3b8' }}>No records matched this path yet.</Typography> : (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                  {records.map((r, i) => (
                    <Box key={i} sx={{ p: 1, bgcolor: '#141424', borderRadius: 1, border: '1px solid #2d2d4a', fontFamily: 'monospace', fontSize: 13, lineHeight: 1.5, color: '#f8fafc', whiteSpace: 'pre-wrap' }}>{JSON.stringify(r, null, 2)}</Box>
                  ))}
                </Box>
              )}
            </Box>
          </Box>
        )}
      </DialogContent>

      <DialogActions sx={{ bgcolor: '#1a1a2e', borderTop: '1px solid #2d2d4a', px: 2.5, py: 1.5 }}>
        <Button onClick={onClose} sx={{ color: '#cbd5e1', textTransform: 'none' }}>Cancel</Button>
        <Button variant="contained" startIcon={<Check />} onClick={() => { onApply(expr, records); onClose(); }} sx={{ bgcolor: '#6366f1', '&:hover': { bgcolor: '#4f46e5' }, textTransform: 'none' }}>Apply Path &amp; Columns</Button>
      </DialogActions>
    </Dialog>
  );
}
