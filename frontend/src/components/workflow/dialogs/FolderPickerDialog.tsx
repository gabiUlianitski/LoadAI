import React, { useState, useEffect } from 'react';
import {
  Dialog, DialogTitle, DialogContent, DialogActions,
  Box, Typography, Button, IconButton, List, ListItemButton,
  ListItemIcon, ListItemText, TextField, CircularProgress
} from '@mui/material';
import { Folder, ArrowUpward, CreateNewFolder, Close, UploadFile, InsertDriveFile } from '@mui/icons-material';
import { API_BASE_URL } from '../../../config';

interface FolderEntry {
  name: string;
  path: string;
}

interface Props {
  open: boolean;
  initialPath?: string;
  onSelect: (path: string) => void;
  onClose: () => void;
}

export default function FolderPickerDialog({ open, initialPath = '', onSelect, onClose }: Props) {
  const [currentPath, setCurrentPath] = useState('');
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [folders, setFolders] = useState<FolderEntry[]>([]);
  const [files, setFiles] = useState<{ name: string; path: string; size?: number }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  const browse = async (targetPath?: string) => {
    setLoading(true);
    setError(null);
    try {
      const qs = targetPath ? `?path=${encodeURIComponent(targetPath)}` : '';
      const res = await fetch(`${API_BASE_URL}/api/filesystem/browse${qs}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `Failed (${res.status})`);
      }
      const data = await res.json();
      setCurrentPath(data.current_path || '');
      setParentPath(data.parent_path ?? null);
      setFolders(data.folders || []);
      setFiles(data.files || []);
    } catch (e: any) {
      if (targetPath) {
        await browse('');
      } else {
        setError(e.message || 'Unable to browse folders');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      setCreating(false);
      setNewFolderName('');
      browse(initialPath || '');
    }
  }, [open]);

  const handleCreateFolder = async () => {
    if (parentPath === null && !currentPath && folders.some(f => f.path.endsWith(':\\'))) return;
    if (!newFolderName.trim()) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/filesystem/mkdir`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parent_path: currentPath, folder_name: newFolderName.trim() }),
      });
      if (!res.ok) throw new Error('Could not create folder');
      const created = await res.json();
      setCreating(false);
      setNewFolderName('');
      await browse(created.path);
    } catch (e: any) {
      setError(e.message || 'Failed to create folder');
    }
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      setError('File exceeds the 25 MB upload limit.');
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('folder', currentPath || '');
      const res = await fetch(`${API_BASE_URL}/api/filesystem/upload`, { method: 'POST', body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `Upload failed (${res.status})`);
      await browse(currentPath);
    } catch (err: any) {
      setError(err.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth PaperProps={{ sx: { bgcolor: '#1e1e32', color: '#e0e0e0' } }}>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', py: 1.5 }}>
        <Typography sx={{ fontWeight: 600, fontSize: 15 }}>Select Destination Folder</Typography>
        <IconButton size="small" onClick={onClose} sx={{ color: '#a0a0c0' }}><Close fontSize="small" /></IconButton>
        <Button component="label" size="small" variant="outlined" startIcon={<UploadFile />} disabled={uploading} sx={{ ml: 'auto', mr: 1, textTransform: 'none', borderColor: '#6366f1', color: '#c7d2fe' }}>
          {uploading ? 'Uploading...' : 'Upload File'}
          <input type="file" hidden accept=".pdf,.csv,.json,.jsonl,.txt,.md,.tsv,.parquet" onChange={handleUploadFile} />
        </Button>
      </DialogTitle>
      <DialogContent dividers sx={{ borderColor: '#2f2f4a' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5 }}>
          <IconButton
            size="small"
            disabled={parentPath === null}
            onClick={() => browse(parentPath || '')}
            sx={{ color: '#c0c0e0', bgcolor: '#282842' }}
            title="Up one level"
          >
            <ArrowUpward fontSize="small" />
          </IconButton>
          <Box sx={{ flex: 1, px: 1.5, py: 0.75, bgcolor: '#141424', borderRadius: 1, fontFamily: 'monospace', fontSize: 12, overflowX: 'auto' }}>
            {currentPath || 'Drives / Root'}
          </Box>
          {currentPath && (
            <IconButton
              size="small"
              onClick={() => setCreating((v) => !v)}
              sx={{ color: '#9c7cff', bgcolor: '#282842' }}
              title="New Folder"
            >
              <CreateNewFolder fontSize="small" />
            </IconButton>
          )}
        </Box>

        {creating && currentPath && (
          <Box sx={{ display: 'flex', gap: 1, mb: 1.5 }}>
            <TextField
              size="small"
              fullWidth
              placeholder="New folder name..."
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleCreateFolder()}
              sx={{ '& .MuiInputBase-root': { bgcolor: '#141424', color: '#fff', fontSize: 13 } }}
            />
            <Button variant="contained" size="small" onClick={handleCreateFolder} sx={{ bgcolor: '#7c4dff' }}>Create</Button>
          </Box>
        )}

        {error && <Typography sx={{ color: '#ff6b6b', fontSize: 12, mb: 1 }}>{error}</Typography>}

        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}><CircularProgress size={24} /></Box>
        ) : (
          <List dense sx={{ maxHeight: 280, overflowY: 'auto', bgcolor: '#141424', borderRadius: 1 }}>
            {folders.length === 0 ? (
              <Typography sx={{ color: '#7070a0', fontSize: 12, p: 2, textAlign: 'center' }}>No subfolders here</Typography>
            ) : (
              folders.map((f) => (
                <ListItemButton key={f.path} onClick={() => browse(f.path)} sx={{ '&:hover': { bgcolor: '#252540' } }}>
                  <ListItemIcon sx={{ minWidth: 32 }}><Folder sx={{ color: '#ffb74d', fontSize: 20 }} /></ListItemIcon>
                  <ListItemText primary={f.name} primaryTypographyProps={{ fontSize: 13 }} />
                </ListItemButton>
              ))
            )}
            {files.map((f) => (
            <ListItemButton key={f.path} onClick={() => { onSelect(f.path); onClose(); }} sx={{ borderRadius: 1 }}>
              <ListItemIcon sx={{ minWidth: 32 }}><InsertDriveFile sx={{ color: '#94a3b8', fontSize: 18 }} /></ListItemIcon>
              <ListItemText primary={f.name} secondary={f.size ? `${(f.size / 1024).toFixed(1)} KB` : undefined} primaryTypographyProps={{ fontSize: 13 }} secondaryTypographyProps={{ fontSize: 11, color: '#94a3b8' }} />
            </ListItemButton>
          ))}
        </List>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 2, py: 1.5 }}>
        <Button onClick={onClose} sx={{ color: '#a0a0c0' }}>Cancel</Button>
        <Button
          variant="contained"
          disabled={!currentPath}
          onClick={() => { onSelect(currentPath); onClose(); }}
          sx={{ bgcolor: '#7c4dff', '&:hover': { bgcolor: '#651fff' } }}
        >
          Select Folder
        </Button>
      </DialogActions>
    </Dialog>
  );
}
