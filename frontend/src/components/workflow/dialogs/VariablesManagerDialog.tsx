import React, { useMemo, useState } from 'react';
import {
  Dialog, DialogTitle, DialogContent, Box, Typography, TextField, Button,
  IconButton, Chip, Select, MenuItem, FormControl, Tooltip, InputAdornment,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TablePagination
} from '@mui/material';
import { Close, Search, Add, Edit, Delete, Check, DataObject } from '@mui/icons-material';

export interface ManagedVariable {
  name: string;
  type: 'string' | 'int' | 'float' | 'boolean' | 'date' | 'json' | 'array';
  defaultValue: string;
  currentValue?: string;
}

interface UsageEntry {
  flow_id: number;
  flow_name: string;
  nodes: string[];
}

interface Props {
  open: boolean;
  onClose: () => void;
  scope: 'workflow' | 'global';
  onScopeChange: (s: 'workflow' | 'global') => void;
  workflowTitle: string;
  workflowVars: ManagedVariable[];
  globalVars: ManagedVariable[];
  variableUsage: Record<string, UsageEntry[]>;
  onAdd: (scope: 'workflow' | 'global', item: ManagedVariable) => Promise<void> | void;
  onUpdate: (scope: 'workflow' | 'global', oldName: string, item: ManagedVariable) => Promise<void> | void;
  onDelete: (scope: 'workflow' | 'global', name: string) => Promise<void> | void;
  onOpenFlow?: (flowId: number) => void;
}

const TYPES: ManagedVariable['type'][] = ['string', 'int', 'float', 'boolean', 'date', 'json', 'array'];

export const VariablesManagerDialog: React.FC<Props> = ({
  open, onClose, scope, onScopeChange, workflowTitle,
  workflowVars, globalVars, variableUsage, onAdd, onUpdate, onDelete, onOpenFlow,
}) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [usageFilter, setUsageFilter] = useState<'all' | 'used' | 'unused'>('all');
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<ManagedVariable['type']>('string');
  const [newVal, setNewVal] = useState('');
  const [editNameKey, setEditNameKey] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editType, setEditType] = useState<ManagedVariable['type']>('string');
  const [editVal, setEditVal] = useState('');

  const activeList = scope === 'global' ? globalVars : workflowVars;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeList.filter((v) => {
      const uses = variableUsage[v.name] || [];
      if (typeFilter !== 'all' && (v.type || 'string') !== typeFilter) return false;
      if (usageFilter === 'used' && uses.length === 0) return false;
      if (usageFilter === 'unused' && uses.length > 0) return false;
      if (!q) return true;
      const val = String(v.currentValue ?? v.defaultValue ?? '').toLowerCase();
      const flowNames = uses.map((u) => u.flow_name.toLowerCase()).join(' ');
      return v.name.toLowerCase().includes(q) || val.includes(q) || flowNames.includes(q);
    });
  }, [activeList, search, typeFilter, usageFilter, variableUsage]);

  const paged = useMemo(
    () => filtered.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage),
    [filtered, page, rowsPerPage]
  );

  const handleCreate = async () => {
    if (!newName.trim()) return;
    await onAdd(scope, {
      name: newName.trim(),
      type: newType,
      defaultValue: newVal,
      currentValue: newVal,
    });
    setNewName('');
    setNewType('string');
    setNewVal('');
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth PaperProps={{ sx: { bgcolor: '#16162a', color: '#f8fafc', border: '1px solid #3d3d5c', borderRadius: 2, height: '84vh' } }}>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #2d2d48', py: 1.5, px: 2.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
          <DataObject sx={{ color: '#818cf8', fontSize: 24 }} />
          <Box>
            <Typography sx={{ fontSize: 17, fontWeight: 700, color: '#f8fafc' }}>Variables Manager</Typography>
            <Typography sx={{ fontSize: 12.5, color: '#94a3b8' }}>
              {scope === 'global' ? 'Global variables shared across all workflows' : `Workflow scope: ${workflowTitle}`}
            </Typography>
          </Box>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Button size="small" variant={scope === 'workflow' ? 'contained' : 'outlined'} onClick={() => { onScopeChange('workflow'); setPage(0); setEditNameKey(null); }} sx={{ fontSize: 13, fontWeight: 600, textTransform: 'none', bgcolor: scope === 'workflow' ? '#6366f1' : 'transparent', borderColor: '#4a4a6a', color: '#f8fafc' }}>
            Workflow ({workflowVars.length})
          </Button>
          <Button size="small" variant={scope === 'global' ? 'contained' : 'outlined'} onClick={() => { onScopeChange('global'); setPage(0); setEditNameKey(null); }} sx={{ fontSize: 13, fontWeight: 600, textTransform: 'none', bgcolor: scope === 'global' ? '#0ea5e9' : 'transparent', borderColor: '#4a4a6a', color: '#f8fafc' }}>
            Global ({globalVars.length})
          </Button>
          <IconButton onClick={onClose} sx={{ color: '#94a3b8', ml: 1 }}><Close /></IconButton>
        </Box>
      </DialogTitle>

      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, p: 2.5, overflow: 'hidden' }}>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center', bgcolor: '#1e1e36', p: 1.25, borderRadius: 1.5, border: '1px solid #333352' }}>
          <TextField size="small" placeholder="New variable name..." value={newName} onChange={(e) => setNewName(e.target.value)} sx={{ flex: '1 1 200px', '& .MuiOutlinedInput-root': { bgcolor: '#131324', color: '#f8fafc', fontSize: 13.5, '& fieldset': { borderColor: '#3d3d5c' } } }} />
          <FormControl size="small" sx={{ minWidth: 120 }}>
            <Select value={newType} onChange={(e) => setNewType(e.target.value as ManagedVariable['type'])} sx={{ bgcolor: '#131324', color: '#f8fafc', fontSize: 13.5, '& fieldset': { borderColor: '#3d3d5c' } }}>
              {TYPES.map((t) => <MenuItem key={t} value={t} sx={{ fontSize: 13.5 }}>{t}</MenuItem>)}
            </Select>
          </FormControl>
          <TextField size="small" placeholder="Default / initial value..." value={newVal} onChange={(e) => setNewVal(e.target.value)} sx={{ flex: '1 1 240px', '& .MuiOutlinedInput-root': { bgcolor: '#131324', color: '#f8fafc', fontSize: 13.5, '& fieldset': { borderColor: '#3d3d5c' } } }} />
          <Button variant="contained" startIcon={<Add />} onClick={handleCreate} sx={{ bgcolor: '#22c55e', '&:hover': { bgcolor: '#16a34a' }, fontSize: 13, fontWeight: 700, textTransform: 'none', px: 2, height: 38 }}>
            Add Variable
          </Button>
        </Box>

        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
          <TextField
            size="small" placeholder="Search by name, value, or workflow..." value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(0); }}
            InputProps={{ startAdornment: <InputAdornment position="start"><Search sx={{ color: '#94a3b8', fontSize: 19 }} /></InputAdornment> }}
            sx={{ flex: '1 1 260px', '& .MuiOutlinedInput-root': { bgcolor: '#1e1e36', color: '#f8fafc', fontSize: 13.5, '& fieldset': { borderColor: '#3d3d5c' } } }}
          />
          <FormControl size="small" sx={{ minWidth: 135 }}>
            <Select value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(0); }} sx={{ bgcolor: '#1e1e36', color: '#f8fafc', fontSize: 13, '& fieldset': { borderColor: '#3d3d5c' } }}>
              <MenuItem value="all">All Types</MenuItem>
              {TYPES.map((t) => <MenuItem key={t} value={t}>{t}</MenuItem>)}
            </Select>
          </FormControl>
          <FormControl size="small" sx={{ minWidth: 150 }}>
            <Select value={usageFilter} onChange={(e) => { setUsageFilter(e.target.value as 'all' | 'used' | 'unused'); setPage(0); }} sx={{ bgcolor: '#1e1e36', color: '#f8fafc', fontSize: 13, '& fieldset': { borderColor: '#3d3d5c' } }}>
              <MenuItem value="all">All Usage ({activeList.length})</MenuItem>
              <MenuItem value="used">Used in Workflows</MenuItem>
              <MenuItem value="unused">Unused Only</MenuItem>
            </Select>
          </FormControl>
          <Typography sx={{ fontSize: 12.5, color: '#94a3b8', ml: 'auto' }}>
            Showing {filtered.length} of {activeList.length}
          </Typography>
        </Box>

        <TableContainer sx={{ flex: 1, border: '1px solid #2d2d48', borderRadius: 1.5, bgcolor: '#131324' }}>
          <Table stickyHeader size="small">
            <TableHead>
              <TableRow>
                {['Variable Name', 'Type', 'Current / Default Value', 'Used In Workflows', 'Actions'].map((h, idx) => (
                  <TableCell key={h} align={idx === 4 ? 'right' : 'left'} sx={{ bgcolor: '#1e1e36', color: '#cbd5e1', fontWeight: 700, fontSize: 13, borderBottom: '1px solid #333352', py: 1.25 }}>
                    {h}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {paged.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} align="center" sx={{ py: 5, color: '#94a3b8', fontSize: 14, border: 0 }}>
                    No matching variables found.
                  </TableCell>
                </TableRow>
              ) : paged.map((v) => {
                const isEditing = editNameKey === v.name;
                const uses = variableUsage[v.name] || [];
                return (
                  <TableRow key={v.name} hover sx={{ '& td': { borderBottom: '1px solid #23233c', py: 1.1, fontSize: 13.5, color: '#f8fafc' } }}>
                    <TableCell sx={{ fontFamily: "'Cascadia Code', 'JetBrains Mono', 'Consolas', monospace", fontWeight: 700, minWidth: 190 }}>
                      {isEditing ? (
                        <TextField size="small" fullWidth value={editName} onChange={(e) => setEditName(e.target.value)} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#1e1e36', color: '#f8fafc', fontSize: 13.5 } }} />
                      ) : v.name}
                    </TableCell>
                    <TableCell sx={{ width: 120 }}>
                      {isEditing ? (
                        <Select size="small" fullWidth value={editType} onChange={(e) => setEditType(e.target.value as ManagedVariable['type'])} sx={{ bgcolor: '#1e1e36', color: '#f8fafc', fontSize: 13 }}>
                          {TYPES.map((t) => <MenuItem key={t} value={t}>{t}</MenuItem>)}
                        </Select>
                      ) : (
                        <Chip label={v.type || 'string'} size="small" sx={{ fontSize: 11.5, fontWeight: 600, bgcolor: '#334155', color: '#f8fafc' }} />
                      )}
                    </TableCell>
                    <TableCell sx={{ maxWidth: 280 }}>
                      {isEditing ? (
                        <TextField size="small" fullWidth value={editVal} onChange={(e) => setEditVal(e.target.value)} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#1e1e36', color: '#f8fafc', fontSize: 13.5 } }} />
                      ) : (
                        <Typography sx={{ fontSize: 13, color: v.currentValue ? '#4ade80' : '#cbd5e1', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {v.currentValue || v.defaultValue || '(empty)'}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell>
                      {uses.length === 0 ? (
                        <Typography sx={{ fontSize: 12, color: '#64748b' }}>Unused</Typography>
                      ) : (
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                          {uses.map((u) => (
                            <Tooltip key={u.flow_id} title={`Nodes: ${u.nodes.join(', ')}${onOpenFlow ? ' (click to open)' : ''}`} arrow>
                              <Chip
                                label={u.flow_name} size="small"
                                onClick={onOpenFlow && u.flow_id ? () => { onOpenFlow(u.flow_id); onClose(); } : undefined}
                                sx={{ fontSize: 11.5, fontWeight: 600, cursor: onOpenFlow ? 'pointer' : 'default', bgcolor: scope === 'global' ? 'rgba(14,165,233,0.2)' : 'rgba(99,102,241,0.2)', color: scope === 'global' ? '#7dd3fc' : '#c7d2fe', border: '1px solid rgba(129,140,248,0.35)' }}
                              />
                            </Tooltip>
                          ))}
                        </Box>
                      )}
                    </TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap', width: 120 }}>
                      {isEditing ? (
                        <>
                          <IconButton size="small" onClick={async () => { await onUpdate(scope, v.name, { name: editName.trim() || v.name, type: editType, defaultValue: editVal, currentValue: editVal }); setEditNameKey(null); }} sx={{ color: '#22c55e' }}><Check /></IconButton>
                          <IconButton size="small" onClick={() => setEditNameKey(null)} sx={{ color: '#94a3b8' }}><Close /></IconButton>
                        </>
                      ) : (
                        <>
                          <IconButton size="small" onClick={() => { setEditNameKey(v.name); setEditName(v.name); setEditType(v.type || 'string'); setEditVal(v.defaultValue ?? v.currentValue ?? ''); }} sx={{ color: '#a78bfa' }}><Edit fontSize="small" /></IconButton>
                          <IconButton size="small" onClick={() => onDelete(scope, v.name)} sx={{ color: '#f87171' }}><Delete fontSize="small" /></IconButton>
                        </>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>

        <TablePagination
          component="div" count={filtered.length} page={page}
          onPageChange={(_, p) => setPage(p)} rowsPerPage={rowsPerPage}
          onRowsPerPageChange={(e) => { setRowsPerPage(parseInt(e.target.value, 10)); setPage(0); }}
          rowsPerPageOptions={[15, 25, 50, 100]}
          sx={{ color: '#cbd5e1', borderTop: '1px solid #2d2d48', '& .MuiTablePagination-selectIcon': { color: '#cbd5e1' } }}
        />
      </DialogContent>
    </Dialog>
  );
};
