import React from 'react';
import { Box, Typography, TextField, Button, IconButton } from '@mui/material';
import { Delete, Save, Download, AccountTree, Star, Tune, PlayArrow, Close, Add } from '@mui/icons-material';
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
  buildFlowSnapshot: (name: string, nList: any[], eList: any[], vList: any[], propsObj: any) => string;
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
}

export function WorkflowToolbar({
  leftPanelCollapsed, openTabs, activeTabKey, selectedFlow, newFlowName, setNewFlowName,
  nodes, edges, flowVariables, wfProperties, runningTabKeys, isRunning,
  hasUnsavedChanges, buildFlowSnapshot, switchToTab, closeTab, setOpenTabs, setActiveTabKey,
  closeCurrentFlow, clearCanvas, deleteFlow, setWfPropsOpen, arrangeFlow, saveCurrentFlow,
  exportWorkflow, runFlow,
}: WorkflowToolbarProps) {
  return (
      <Box sx={{
        position: 'absolute', top: 0, left: leftPanelCollapsed ? 48 : 280, right: 0, height: 50, transition: 'left 0.18s ease',
        background: 'linear-gradient(135deg, #1a1a2e 0%, #16162a 100%)',
        borderBottom: '1px solid #2d2d44',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 2, zIndex: 10,
      }}>
        {/* Left side - Persistent Open Workflow Tabs */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flex: 1, minWidth: 0, overflowX: 'auto', mr: 1.5, py: 0.5 }}>
          {openTabs.map((tab) => {
            const isActive = tab.key === activeTabKey;
            const label = isActive
              ? (selectedFlow?.flow_name || newFlowName.trim() || 'New Flow')
              : (tab.flow?.flow_name || tab.newFlowName.trim() || 'New Flow');
            const isDirty = isActive
              ? hasUnsavedChanges()
              : (Boolean(tab.flow) || tab.nodes.length > 0 || tab.edges.length > 0) &&
                buildFlowSnapshot(tab.flow?.flow_name || tab.newFlowName || '', tab.nodes, tab.edges, tab.flowVariables, tab.wfProperties) !== tab.lastSavedSnapshot;
            const isMain = Boolean(isActive ? selectedFlow?.is_main : tab.flow?.is_main);
            return (
              <Box
                key={tab.key}
                onClick={() => switchToTab(tab.key)}
                sx={{
                  display: 'flex', alignItems: 'center', gap: 1,
                  bgcolor: isActive ? '#252540' : '#16162a',
                  px: 1.5, py: 0.6, borderRadius: 2, cursor: 'pointer', flexShrink: 0,
                  border: isActive ? '1px solid #6366f1' : '1px solid #2d2d44',
                  transition: 'all 0.15s ease',
                  '&:hover': { bgcolor: '#252540', borderColor: isActive ? '#6366f1' : '#4a4a6a' },
                }}
              >
                <Box sx={{
                  width: 24, height: 24, borderRadius: 1, color: '#fff',
                  background: isMain ? 'linear-gradient(135deg, #f59e0b, #fbbf24)' : tab.flow ? 'linear-gradient(135deg, #6366f1, #8b5cf6)' : 'linear-gradient(135deg, #22c55e, #4ade80)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                  {isMain ? <Star sx={{ fontSize: 15 }} /> : tab.flow ? <AccountTree sx={{ fontSize: 14 }} /> : <Add sx={{ fontSize: 15 }} />}
                </Box>
                <Box>
                  <Typography sx={{ fontSize: 9.5, color: isActive ? '#a5b4fc' : '#707090', lineHeight: 1.1 }}>
                    {tab.flow ? (isActive ? 'Editing:' : 'Open:') : 'New flow:'}
                  </Typography>
                  <Typography sx={{ fontSize: 13, fontWeight: isActive ? 700 : 500, color: isActive ? '#f8fafc' : '#cbd5e1', lineHeight: 1.2, maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 0.75 }}>
                    <span>{label}</span>{isDirty && <Box component="span" title="Unsaved changes" sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: '#f59e0b', flexShrink: 0 }} />}
                    {runningTabKeys.includes(tab.key) && (
                      <Box component="span" sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: '#22c55e', boxShadow: '0 0 8px #22c55e', flexShrink: 0 }} />
                    )}
                  </Typography>
                </Box>
                <IconButton
                  size="small"
                  onClick={(e) => { e.stopPropagation(); closeTab(tab.key); }}
                  title="Close tab"
                  sx={{ p: 0.25, ml: 0.25, color: '#94a3b8', '&:hover': { color: '#ef4444', bgcolor: 'rgba(239,68,68,0.14)' } }}
                >
                  <Close sx={{ fontSize: 14 }} />
                </IconButton>
              </Box>
            );
          })}

          {!selectedFlow && (
            <Box sx={{
              display: 'flex', alignItems: 'center', gap: 1,
              bgcolor: '#1a3a1a', px: 1.5, py: 0.5, borderRadius: 2,
              border: '1px solid #22c55e', flexShrink: 0,
            }}>
              <TextField
                size="small"
                placeholder="New flow name..."
                value={newFlowName}
                onChange={(e) => {
                  const val = e.target.value;
                  setNewFlowName(val);
                  if (!activeTabKey) {
                    const newKey = `new-${Date.now()}`;
                    const snap = buildFlowSnapshot('', nodes, edges, flowVariables, wfProperties);
                    setOpenTabs((prev) => [...prev, { key: newKey, flow: null, newFlowName: val, nodes, edges, flowVariables, wfProperties, lastSavedSnapshot: snap }]);
                    setActiveTabKey(newKey);
                  }
                }}
                variant="standard"
                sx={{
                  width: 140,
                  '& .MuiInput-root': { color: '#e0e0e0', fontSize: 13, fontWeight: 600 },
                  '& .MuiInput-underline:before': { borderBottomColor: '#3d3d54' },
                  '& .MuiInput-underline:after': { borderBottomColor: '#22c55e' },
                }}
              />
            </Box>
          )}
        </Box>

        {/* Right side - Actions */}
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button size="small" variant="outlined" startIcon={<Close />} onClick={() => closeCurrentFlow()}
            sx={{ color: '#e0e0e0', borderColor: '#3d3d54', '&:hover': { borderColor: '#ef4444', color: '#ef4444' } }}>
            Close
          </Button>
          <Button size="small" variant="outlined" startIcon={<Delete />} onClick={clearCanvas}
            sx={{ color: '#e0e0e0', borderColor: '#3d3d54', '&:hover': { borderColor: '#ef4444', color: '#ef4444' } }}>
            Clear
          </Button>
          {selectedFlow && (
            <Button size="small" variant="outlined" startIcon={<Delete />} onClick={() => deleteFlow(selectedFlow)}
              sx={{ color: '#ef4444', borderColor: 'rgba(239,68,68,0.5)', '&:hover': { borderColor: '#ef4444', bgcolor: 'rgba(239,68,68,0.12)' } }}>
              Delete Flow
            </Button>
          )}
          <Button size="small" variant="outlined" startIcon={<Tune />} onClick={() => setWfPropsOpen(true)} sx={{ color: '#93c5fd', borderColor: 'rgba(59,130,246,0.5)', '&:hover': { borderColor: '#3b82f6', bgcolor: 'rgba(59,130,246,0.12)' } }}>Properties</Button>
          <Button size="small" variant="outlined" startIcon={<AccountTree />} onClick={arrangeFlow}
            disabled={nodes.length === 0}
            sx={{ color: '#c4b5fd', borderColor: 'rgba(139,92,246,0.5)', '&:hover': { borderColor: '#8b5cf6', bgcolor: 'rgba(139,92,246,0.12)' } }}>
            Arrange Flow
          </Button>
          <Button size="small" variant="contained" startIcon={<Save />} onClick={() => saveCurrentFlow()}
            sx={{ bgcolor: '#22c55e', '&:hover': { bgcolor: '#16a34a' } }}>
            Save
          </Button>
          <Button size="small" variant="outlined" startIcon={<Download />} onClick={exportWorkflow}
            sx={{ color: '#e0e0e0', borderColor: '#3d3d54', '&:hover': { borderColor: '#6366f1' } }}>
            Export
          </Button>
          <Button 
            size="small" 
            variant="contained" 
            startIcon={isRunning ? <Close /> : <PlayArrow />} 
            onClick={runFlow}
            sx={{ 
              bgcolor: isRunning ? '#ef4444' : '#6366f1', 
              '&:hover': { bgcolor: isRunning ? '#dc2626' : '#5558dd' },
              animation: isRunning ? 'pulse-btn 1s infinite' : 'none',
              '@keyframes pulse-btn': {
                '0%, 100%': { opacity: 1 },
                '50%': { opacity: 0.7 },
              },
            }}
          >
            {isRunning ? 'Stop' : 'Run'}
          </Button>
        </Box>
      </Box>
  );
}
