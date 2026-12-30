import React, { useState } from 'react';
import {
  Box, Typography, TextField, Button, IconButton, Select, MenuItem, Tooltip,
  Divider, Menu, ListItemIcon, ListItemText,
} from '@mui/material';
import {
  Delete, Save, Download, AccountTree, Star, Tune, PlayArrow, Close, Add,
  MoreVert, CleaningServices, TabUnselected, Dns, Folder, CreateNewFolder,
} from '@mui/icons-material';
import type { FlowData } from '../workflowHelpers';

interface WorkflowToolbarProps {
  leftPanelCollapsed: boolean;
  openTabs: any[];
  activeTabKey: string | null;
  selectedFlow: FlowData | null;
  newFlowName: string;
  setNewFlowName: (v: string) => void;
  nodes: any[];
  edges: any[];
  flowVariables: any[];
  wfProperties: any;
  runningTabKeys: string[];
  isRunning: boolean;
  hasUnsavedChanges: () => boolean;
  buildFlowSnapshot: (name: string, nList: any[], eList: any[], vList: any[], propsObj: any, workerVal?: string) => string;
  switchToTab: (key: string) => void;
  closeTab: (key: string, skipGuard?: boolean) => void;
  setOpenTabs: React.Dispatch<React.SetStateAction<any[]>>;
  setActiveTabKey: React.Dispatch<React.SetStateAction<string | null>>;
  closeCurrentFlow: () => void;
  clearCanvas: () => void;
  deleteFlow: (flow: FlowData) => void;
  setWfPropsOpen: (v: boolean) => void;
  arrangeFlow: () => void;
  saveCurrentFlow: () => void;
  exportWorkflow: () => void;
  runFlow: () => void;
  workers?: any[];
  targetWorker?: string;
  setTargetWorker?: (v: string) => void;
  folders?: string[];
  selectedFolder?: string;
  onSelectFolder?: (v: string) => void;
  onOpenNewFolderPrompt?: () => void;
}

export function WorkflowToolbar({
  leftPanelCollapsed, openTabs, activeTabKey, selectedFlow, newFlowName, setNewFlowName,
  nodes, edges, flowVariables, wfProperties, runningTabKeys, isRunning,
  hasUnsavedChanges, buildFlowSnapshot, switchToTab, closeTab, setOpenTabs, setActiveTabKey,
  closeCurrentFlow, clearCanvas, deleteFlow, setWfPropsOpen, arrangeFlow, saveCurrentFlow,
  exportWorkflow, runFlow, workers = [], targetWorker = 'auto', setTargetWorker,
  folders = [], selectedFolder = '', onSelectFolder, onOpenNewFolderPrompt,
}: WorkflowToolbarProps) {
  const [moreAnchor, setMoreAnchor] = useState<null | HTMLElement>(null);
  const currentDirty = hasUnsavedChanges();
  const segBtnSx = {
    width: 30, height: 30, borderRadius: 1, color: '#94a3b8',
    transition: 'all 0.14s ease',
    '&:hover': { color: '#f8fafc', bgcolor: 'rgba(129,140,248,0.16)' },
    '&.Mui-disabled': { color: '#475569' },
  };
  return (
    <Box sx={{
      position: 'absolute', top: 0, left: leftPanelCollapsed ? 48 : 280, right: 0, height: 48,
      transition: 'left 0.18s ease', background: 'linear-gradient(180deg, #16162a 0%, #121223 100%)',
      borderBottom: '1px solid rgba(148,163,184,0.14)', display: 'flex', alignItems: 'center',
      justifyContent: 'space-between', px: 1.5, gap: 1.5, zIndex: 10,
    }}>
      <Box sx={{ display: 'flex', alignItems: 'flex-end', alignSelf: 'stretch', pt: '10px', pr: 2, mr: 0.5, borderRight: '1px solid rgba(148,163,184,0.22)', flex: 1, minWidth: 0, overflow: 'hidden' }}>
        {openTabs.map((tab, idx) => {
          const isActive = tab.key === activeTabKey;
          const label = isActive ? (selectedFlow?.flow_name || newFlowName.trim() || 'New Flow') : (tab.flow?.flow_name || tab.newFlowName.trim() || 'New Flow');
          const isDirty = isActive ? currentDirty : (Boolean(tab.flow) || tab.nodes.length > 0 || tab.edges.length > 0) && buildFlowSnapshot(tab.flow?.flow_name || tab.newFlowName || '', tab.nodes, tab.edges, tab.flowVariables, tab.wfProperties, String((tab.flow as any)?.properties?.target_worker || (tab.wfProperties as any)?.target_worker || 'auto')) !== tab.lastSavedSnapshot;
          const isMain = Boolean(isActive ? selectedFlow?.is_main : tab.flow?.is_main);
          const isTabRunning = runningTabKeys.includes(tab.key);
          return (
            <Tooltip key={tab.key} title={`${label}${isDirty ? ' ? Unsaved' : ''}`} placement="bottom" enterDelay={400}>
              <Box onClick={() => switchToTab(tab.key)} sx={{
                display: 'flex', alignItems: 'center', gap: 0.65, flex: isActive ? '0 0 auto' : '1 1 120px', maxWidth: isActive ? 480 : 165, minWidth: isActive ? 140 : 38,
                height: 38, px: 1.15, ml: idx === 0 ? 0 : '-10px',
                borderRadius: '10px 10px 0 0', cursor: 'pointer', position: 'relative',
                zIndex: isActive ? 5 : 1,
                bgcolor: isActive ? '#252542' : '#17172c',
                borderTop: isActive ? '2px solid #818cf8' : '1px solid rgba(148,163,184,0.18)',
                borderLeft: isActive ? '1px solid rgba(129,140,248,0.45)' : '1px solid rgba(148,163,184,0.16)',
                borderRight: isActive ? '1px solid rgba(129,140,248,0.45)' : '1px solid rgba(148,163,184,0.16)',
                boxShadow: isActive ? '0 -2px 10px rgba(0,0,0,0.42)' : '-2px 0 6px rgba(0,0,0,0.28)',
                transition: 'background-color 0.14s ease',
                '&:hover': { bgcolor: isActive ? '#282848' : '#1f1f3a', zIndex: isActive ? 5 : 3 },
              }}>
                <Box sx={{ width: 17, height: 17, borderRadius: 0.75, flexShrink: 0, color: '#fff', background: isMain ? 'linear-gradient(135deg, #f59e0b, #fbbf24)' : tab.flow ? 'linear-gradient(135deg, #6366f1, #8b5cf6)' : 'linear-gradient(135deg, #10b981, #34d399)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {isMain ? <Star sx={{ fontSize: 10 }} /> : tab.flow ? <AccountTree sx={{ fontSize: 10 }} /> : <Add sx={{ fontSize: 11 }} />}
                </Box>
                <Typography sx={{ fontSize: 12.5, fontWeight: isActive ? 600 : 500, color: isActive ? '#f8fafc' : '#94a3b8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, minWidth: 0 }}>
                  {label}
                </Typography>
                {isTabRunning ? <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: '#22c55e', boxShadow: '0 0 8px #22c55e', flexShrink: 0 }} /> : isDirty ? <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: '#f59e0b', flexShrink: 0 }} /> : null}
                <IconButton size="small" onClick={(e) => { e.stopPropagation(); closeTab(tab.key); }} sx={{ p: 0.2, flexShrink: 0, color: '#64748b', '&:hover': { color: '#f87171', bgcolor: 'rgba(239,68,68,0.16)' } }}>
                  <Close sx={{ fontSize: 12 }} />
                </IconButton>
              </Box>
            </Tooltip>
          );
        })}
        {!selectedFlow && (
          <Box sx={{ display: 'flex', alignItems: 'center', height: 32, px: 1.25, borderRadius: 1.5, bgcolor: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.45)', flexShrink: 0 }}>
            <TextField size="small" placeholder="Name new workflow..." value={newFlowName} onChange={(e) => {
              const val = e.target.value; setNewFlowName(val);
              if (!activeTabKey) { const k = `new-${Date.now()}`; setOpenTabs((p) => [...p, { key: k, flow: null, newFlowName: val, nodes, edges, flowVariables, wfProperties, lastSavedSnapshot: buildFlowSnapshot('', nodes, edges, flowVariables, wfProperties) }]); setActiveTabKey(k); }
            }} variant="standard" InputProps={{ disableUnderline: true }} sx={{ width: 135, '& .MuiInput-input': { color: '#ecfdf5', fontSize: 12.5, fontWeight: 600, py: 0 } }} />
          </Box>
        )}
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0, pl: 0.5 }}>
        {/* 5. Rest of functionalities pill */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, px: 0.5, height: 32, borderRadius: 1.5, bgcolor: '#1b1b32', border: '1px solid rgba(148,163,184,0.18)' }}>
          <Tooltip title="Workflow Properties & Logging"><IconButton size="small" onClick={() => setWfPropsOpen(true)} sx={segBtnSx}><Tune sx={{ fontSize: 16 }} /></IconButton></Tooltip>
          <Tooltip title="Auto-Arrange Canvas"><span><IconButton size="small" onClick={arrangeFlow} disabled={nodes.length === 0} sx={segBtnSx}><AccountTree sx={{ fontSize: 16 }} /></IconButton></span></Tooltip>
          <Tooltip title="More Flow Actions"><IconButton size="small" onClick={(e) => setMoreAnchor(e.currentTarget)} sx={segBtnSx}><MoreVert sx={{ fontSize: 16 }} /></IconButton></Tooltip>
        </Box>
        <Menu anchorEl={moreAnchor} open={Boolean(moreAnchor)} onClose={() => setMoreAnchor(null)} PaperProps={{ sx: { mt: 0.75, minWidth: 185, bgcolor: '#1e1e36', color: '#e2e8f0', border: '1px solid #334155', borderRadius: 2 } }}>
          <MenuItem onClick={() => { setMoreAnchor(null); exportWorkflow(); }} sx={{ fontSize: 13 }}><ListItemIcon><Download sx={{ fontSize: 17, color: '#94a3b8' }} /></ListItemIcon><ListItemText>Export Workflow JSON</ListItemText></MenuItem>
          <MenuItem onClick={() => { setMoreAnchor(null); clearCanvas(); }} sx={{ fontSize: 13 }}><ListItemIcon><CleaningServices sx={{ fontSize: 17, color: '#94a3b8' }} /></ListItemIcon><ListItemText>Clear Canvas</ListItemText></MenuItem>
          {selectedFlow && <Divider sx={{ borderColor: '#334155', my: 0.5 }} />}
          {selectedFlow && <MenuItem onClick={() => { setMoreAnchor(null); deleteFlow(selectedFlow); }} sx={{ fontSize: 13, color: '#f87171' }}><ListItemIcon><Delete sx={{ fontSize: 17, color: '#f87171' }} /></ListItemIcon><ListItemText>Delete Workflow</ListItemText></MenuItem>}
        </Menu>

        {/* 4 & 3. Server Instances Dropdown + Run */}
        <Box sx={{ display: 'flex', alignItems: 'center', bgcolor: '#1e1e36', border: '1px solid rgba(129,140,248,0.35)', borderRadius: 1.5, overflow: 'hidden', height: 32 }}>
          {setTargetWorker && (
            <Select size="small" value={targetWorker || 'auto'} onChange={(e) => setTargetWorker(String(e.target.value))} renderValue={(val) => (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6 }}>
                <Dns sx={{ fontSize: 13, color: '#818cf8' }} />
                <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e2e8f0' }}>{val === 'auto' ? (workers.length === 0 ? 'Local Server' : 'Auto') : String(val)}</Typography>
              </Box>
            )} sx={{ height: 32, minWidth: 96, maxWidth: 145, color: '#e2e8f0', fontSize: 12, '& .MuiOutlinedInput-notchedOutline': { border: 'none' }, '& .MuiSelect-select': { py: 0, pl: 1, pr: '24px !important' }, '& .MuiSelect-icon': { color: '#94a3b8', right: 4 } }}>
              <MenuItem value="auto">{workers.length === 0 ? "Local Server (No Instance)" : "Server: Auto (Best Available)"}</MenuItem>
              {workers.map((w: any) => (<MenuItem key={w.worker_id} value={w.worker_id}>{w.worker_id} ({w.status === 'online' ? `CPU ${Math.round(w.cpu_percent || 0)}% ? ${w.active_jobs}/${w.max_concurrent_jobs}` : 'offline'})</MenuItem>))}
            </Select>
          )}
          <Button size="small" variant="contained" startIcon={isRunning ? <Close sx={{ fontSize: 16 }} /> : <PlayArrow sx={{ fontSize: 16 }} />} onClick={runFlow} sx={{ height: 32, px: 1.75, minWidth: 74, flexShrink: 0, borderRadius: 0, textTransform: 'none', fontWeight: 600, fontSize: 12.5, bgcolor: isRunning ? '#ef4444' : '#6366f1', '&:hover': { bgcolor: isRunning ? '#dc2626' : '#4f46e5' } }}>
            {isRunning ? 'Stop' : 'Run'}
          </Button>
        </Box>

        {/* 2. Save */}
        <Button size="small" variant="contained" startIcon={<Save sx={{ fontSize: 16 }} />} onClick={() => saveCurrentFlow()} sx={{ height: 32, px: 1.5, borderRadius: 1.5, textTransform: 'none', fontWeight: 600, fontSize: 12.5, bgcolor: '#16a34a', '&:hover': { bgcolor: '#15803d' } }}>
          Save{currentDirty && <Box component="span" sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: '#fde047', ml: 0.75 }} />}
        </Button>

        {/* 1. Separate Close (X) button at far right */}
        <Tooltip title="Close Workflow">
          <IconButton
            size="small"
            onClick={() => closeCurrentFlow()}
            sx={{
              width: 32,
              height: 32,
              borderRadius: 1.5,
              color: '#94a3b8',
              bgcolor: '#1b1b32',
              border: '1px solid rgba(148,163,184,0.22)',
              '&:hover': { color: '#f87171', bgcolor: 'rgba(239,68,68,0.16)', borderColor: 'rgba(239,68,68,0.5)' },
            }}
          >
            <Close sx={{ fontSize: 16 }} />
          </IconButton>
        </Tooltip>
      </Box>
    </Box>
  );
}
