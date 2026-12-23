/**
 * Dropdown of saved connectors for `connector` config fields (dark workflow dialog style).
 */
import { useCallback, useEffect, useState } from 'react';
import {
  Box, Button, CircularProgress, FormControl, IconButton,
  MenuItem, Select, TextField, Tooltip, Typography
} from '@mui/material';
import { Add, FolderOpen, OpenInNew, Refresh } from '@mui/icons-material';
import { useLabels } from '../../../contexts/LabelsContext';
import { Connector, ConnectorCategory, connectorsApi, providerInfo } from '../../../lib/connectors';
import FolderPickerDialog from '../dialogs/FolderPickerDialog';

const STATUS_COLOR: Record<string, string> = { connected: '#22c55e', untested: '#8080a0', error: '#ef4444' };

interface ConnectorSelectProps {
  value: string;
  categories: ConnectorCategory[];
  providers?: string[];
  onChange: (connectorId: string) => void;
  onFilenameChange?: (filename: string) => void;
  sx?: Record<string, any>;
}

export default function ConnectorSelect({ value, categories, providers, onChange, onFilenameChange, sx }: ConnectorSelectProps) {
  const providerKey = (providers || []).join(',');
  const { t } = useLabels();
  const [connectors, setConnectors] = useState<Connector[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const categoryKey = categories.join(',');
  const supportsFileCreate = categories.includes('file') || categories.includes('storage');

  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newFolder, setNewFolder] = useState('');
  const [newFilename, setNewFilename] = useState('output.jsonl');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const cats = categoryKey ? (categoryKey.split(',') as ConnectorCategory[]) : undefined;
      const list = await connectorsApi.list(cats);
      const rawOnly = cats && cats.includes('storage') && !cats.includes('db');
      let filtered = rawOnly ? list.filter((c) => !c.dimensions && c.provider !== 'npy') : list;
      if (providerKey) { const allow = new Set(providerKey.split(',')); filtered = filtered.filter((c) => allow.has(String(c.provider || '').toLowerCase())); }
      setConnectors(filtered);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [categoryKey, providerKey]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async () => {
    if (!newName.trim() || !newFolder.trim()) {
      setCreateError('Connector name and folder path are required');
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const cleanFolder = newFolder.trim().replace(/[\\/]+$/, '');
      const cleanFile = newFilename.trim() || 'output.jsonl';
      const sep = cleanFolder.includes('/') ? '/' : '\\';
      const created = await connectorsApi.create({
        name: newName.trim(),
        category: 'storage',
        provider: 'local_files',
        config: {
          directory: cleanFolder,
          file_pattern: cleanFile,
          file_path: `${cleanFolder}${sep}${cleanFile}`,
        },
        credentials: {},
      });
      await load();
      onChange(created.id);
      if (onFilenameChange && cleanFile) onFilenameChange(cleanFile);
      setShowCreate(false);
      setNewName('');
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  const hasMatch = Boolean(value) && connectors.some((c) => c.id === value);
  const missing = Boolean(value) && !loading && !hasMatch;

  return (
    <Box>
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
        <FormControl fullWidth size="small">
          <Select
            value={hasMatch ? value : ''}
            displayEmpty
            onChange={(e) => {
              const val = String(e.target.value);
              if (val === '__create_new__') {
                setShowCreate(true);
                return;
              }
              onChange(val);
            }}
            sx={sx}
            MenuProps={{ PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#e0e0e0' } } } }}
          >
            <MenuItem value="" disabled>
              <em style={{ color: '#8080a0' }}>{loading ? '?' : t('connectors.select_placeholder')}</em>
            </MenuItem>
            {supportsFileCreate && (
              <MenuItem value="__create_new__" sx={{ color: '#a78bfa !important', fontWeight: 600 }}>
                + Create new file connector...
              </MenuItem>
            )}
            {connectors.map((c) => (
              <MenuItem key={c.id} value={c.id}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, width: '100%' }}>
                  <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: STATUS_COLOR[c.status] || '#8080a0', flexShrink: 0 }} />
                  <Typography sx={{ fontSize: 13, flex: 1 }} noWrap>{c.name}</Typography>
                  <Typography sx={{ fontSize: 11, color: '#a0a0c0' }}>
                    {providerInfo(c.provider).label}
                  </Typography>
                </Box>
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        {supportsFileCreate && (
          <Tooltip title="Create new file connector" arrow>
            <IconButton
              size="small"
              onClick={() => setShowCreate((prev) => !prev)}
              sx={{ color: showCreate ? '#a78bfa' : '#a0a0c0', border: '1px solid #3a3a5a', borderRadius: 1 }}
            >
              <Add fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
        <Tooltip title={t('common.refresh')} arrow>
          <span>
            <IconButton size="small" onClick={load} disabled={loading} sx={{ color: '#a0a0c0' }}>
              {loading ? <CircularProgress size={16} sx={{ color: '#8b5cf6' }} /> : <Refresh fontSize="small" />}
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title={t('connectors.manage')} arrow>
          <IconButton size="small" component="a" href="/connectors" target="_blank" rel="noreferrer" sx={{ color: '#a0a0c0' }}>
            <OpenInNew fontSize="small" />
          </IconButton>
        </Tooltip>
      </Box>

      {showCreate && supportsFileCreate && (
        <Box sx={{ mt: 1.5, p: 1.5, bgcolor: '#1a1a2e', borderRadius: 1.5, border: '1px solid #4c4f7a', display: 'flex', flexDirection: 'column', gap: 1.25 }}>
          <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#c4b5fd' }}>
            New File / Storage Connector
          </Typography>
          <TextField
            size="small"
            fullWidth
            label="Connector Name"
            placeholder="e.g., Export Output Folder"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            sx={{ '& .MuiInputBase-root': { bgcolor: '#252540', color: '#fff', fontSize: 12 }, '& .MuiInputLabel-root': { color: '#94a3b8', fontSize: 12 } }}
          />
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
            <TextField
              size="small"
              fullWidth
              label="Folder Path"
              placeholder="C:\data\output"
              value={newFolder}
              onChange={(e) => setNewFolder(e.target.value)}
              sx={{ '& .MuiInputBase-root': { bgcolor: '#252540', color: '#fff', fontSize: 12 }, '& .MuiInputLabel-root': { color: '#94a3b8', fontSize: 12 } }}
            />
            <Button
              size="small"
              variant="outlined"
              startIcon={<FolderOpen sx={{ fontSize: 15 }} />}
              onClick={() => setFolderPickerOpen(true)}
              sx={{ color: '#a78bfa', borderColor: '#6366f1', textTransform: 'none', whiteSpace: 'nowrap', py: 0.9 }}
            >
              Browse
            </Button>
          </Box>
          <TextField
            size="small"
            fullWidth
            label="File Name"
            placeholder="output.jsonl"
            value={newFilename}
            onChange={(e) => setNewFilename(e.target.value)}
            sx={{ '& .MuiInputBase-root': { bgcolor: '#252540', color: '#fff', fontSize: 12 }, '& .MuiInputLabel-root': { color: '#94a3b8', fontSize: 12 } }}
          />
          {createError && (
            <Typography sx={{ fontSize: 11, color: '#ef4444' }}>?? {createError}</Typography>
          )}
          <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1 }}>
            <Button size="small" onClick={() => { setShowCreate(false); setCreateError(null); }} sx={{ color: '#94a3b8', textTransform: 'none' }}>
              Cancel
            </Button>
            <Button
              size="small"
              variant="contained"
              disabled={creating}
              onClick={handleCreate}
              sx={{ bgcolor: '#6366f1', '&:hover': { bgcolor: '#4f46e5' }, textTransform: 'none' }}
            >
              {creating ? 'Creating...' : 'Create & Select'}
            </Button>
          </Box>
        </Box>
      )}

      {error && <Typography sx={{ fontSize: 11, color: '#ef4444', mt: 0.5 }}>?? {t('connectors.load_error')}: {error}</Typography>}
      {!error && !loading && connectors.length === 0 && !showCreate && (
        <Typography sx={{ fontSize: 11, color: '#f59e0b', mt: 0.5 }}>?? {t('connectors.none_available')}</Typography>
      )}
      {missing && (
        <Typography sx={{ fontSize: 11, color: '#ef4444', mt: 0.5 }}>?? {t('connectors.missing_selected')}</Typography>
      )}

      <FolderPickerDialog
        open={folderPickerOpen}
        initialPath={newFolder}
        onSelect={(selectedPath) => {
          setNewFolder(selectedPath);
          setFolderPickerOpen(false);
        }}
        onClose={() => setFolderPickerOpen(false)}
      />
    </Box>
  );
}
