import { Dialog, DialogTitle, DialogContent, DialogActions } from '@mui/material';
import React from 'react';
import {
  Box, Typography, TextField, Button, IconButton, Tabs, Tab, Select, MenuItem,
  FormControl, Chip, Divider, Tooltip, Menu, Skeleton,
} from '@mui/material';
import {
  Delete, Edit, AccountTree, Search, Add, DataObject, Send, ViewModule,
  Storage, InsertDriveFile, ChevronLeft, ChevronRight, KeyboardArrowUp, KeyboardArrowDown,
  Folder, FolderOpen, CreateNewFolder, DriveFileMove, ExpandMore, ChevronRight as ChevronRightIcon, Star, ContentCopy,
} from '@mui/icons-material';
import { API_BASE_URL } from '../../../config';
import { showToast } from '../../UiDialogProvider';
import ConnectorsSidebarTab from './ConnectorsSidebarTab';
import { renderComponentIcon, VARIABLE_TYPES, type FlowData, type Template } from '../workflowHelpers';

interface FlowVariable {
  name: string;
  type: 'string' | 'int' | 'float' | 'boolean' | 'date' | 'json' | 'array';
  defaultValue: string;
  currentValue?: string;
}

interface ChatMessage {
  id: string;
  sender: 'bot' | 'user' | 'system';
  text: string;
  timestamp: Date;
  durationMs?: number;
  interactiveType?: 'buttons' | 'dropdown' | 'date';
  options?: { label: string; value: string }[];
  outputVariable?: string;
}

export function WorkflowSidebar({
  leftPanelCollapsed, setLeftPanelCollapsed, sidebarTab, setSidebarTab,
  searchQuery, setSearchQuery, componentCategories, filteredCategories,
  collapsedCategories, setCollapsedCategories, saveCollapsed, toggleCategory, handleDragStart,
  templates, getTemplateIcon, setDraggedType,
  flows, flowsLoading, selectedFlow, createNewFlow, loadFlow, fetchFlows,
  flowVariables, setFlowVariables, globalVariables, setGlobalVariables,
  variableScope, setVariableScope, editingVarIndex, setEditingVarIndex,
  editVarName, setEditVarName, editVarType, setEditVarType, editVarDefault, setEditVarDefault,
  showAddVar, setShowAddVar, addVarName, setAddVarName, addVarType, setAddVarType, addVarDefault, setAddVarDefault,
  variableUsage, loadGlobalVariables, setVarManagerOpen,
  simChatMinimized, setSimChatMinimized, chatMessages, setChatMessages, clearChat,
  chatInput, setChatInput, handleChatSubmit, chatMessagesEndRef,
}: any) {
  const [folders, setFolders] = React.useState<string[]>([]);
  const [expandedFolders, setExpandedFolders] = React.useState<Record<string, boolean>>({});
  const [creatingFolder, setCreatingFolder] = React.useState(false);
  const [newFolderName, setNewFolderName] = React.useState('');
  const [renamingFolder, setRenamingFolder] = React.useState<string | null>(null);
  const [renameFolderVal, setRenameFolderVal] = React.useState('');
  const [dragOverFolder, setDragOverFolder] = React.useState<string | null>(null);
  const [moveMenuAnchor, setMoveMenuAnchor] = React.useState<{ el: HTMLElement; flow: any } | null>(null);
  const [confirmFlowAction, setConfirmFlowAction] = React.useState<{ type: 'duplicate' | 'move'; flow: any; targetFolder?: string } | null>(null);

  const loadFolders = React.useCallback(async () => {
    try {
      const r = await fetch(`${API_BASE_URL}/state-flows/folders`);
      if (r.ok) { const d = await r.json(); setFolders(Array.isArray(d.folders) ? d.folders : []); }
    } catch {}
  }, []);

  React.useEffect(() => { if (sidebarTab === 0) loadFolders(); }, [sidebarTab, flows, loadFolders]);

  const handleCreateFolder = async () => {
    const nm = newFolderName.trim();
    if (!nm) return;
    const r = await fetch(`${API_BASE_URL}/state-flows/folders`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nm }),
    });
    if (r.ok) {
      setNewFolderName(''); setCreatingFolder(false);
      setExpandedFolders((prev) => ({ ...prev, [nm]: true }));
      await loadFolders(); showToast(`Folder "${nm}" created`);
    }
  };

  const handleRenameFolder = async (oldName: string) => {
    const nm = renameFolderVal.trim();
    if (!nm || nm === oldName) { setRenamingFolder(null); return; }
    const r = await fetch(`${API_BASE_URL}/state-flows/folders`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ old_name: oldName, new_name: nm }),
    });
    if (r.ok) {
      setRenamingFolder(null); setExpandedFolders((prev) => ({ ...prev, [nm]: true }));
      await loadFolders(); fetchFlows(); showToast(`Renamed folder to "${nm}"`);
    }
  };

  const handleDeleteFolder = async (folderName: string) => {
    const r = await fetch(`${API_BASE_URL}/state-flows/folders/${encodeURIComponent(folderName)}`, { method: 'DELETE' });
    if (r.ok) { await loadFolders(); fetchFlows(); showToast(`Folder "${folderName}" removed`); }
  };

  const moveFlowToFolder = async (flowId: number, targetFolder: string) => {
    const r = await fetch(`${API_BASE_URL}/state-flows/${flowId}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ folder_name: targetFolder }),
    });
    if (r.ok) {
      setExpandedFolders(targetFolder ? { [targetFolder]: true } : {});
      await loadFolders(); fetchFlows();
      showToast(targetFolder ? `Moved to "${targetFolder}"` : 'Moved to Unfiled');
    }
  };

  const duplicateFlow = async (flow: any) => {
    try {
      const detailRes = await fetch(`${API_BASE_URL}/state-flows/${flow.id}`);
      const full = detailRes.ok ? await detailRes.json() : flow;
      const existingNames = new Set(flows.map((f: any) => String(f.flow_name || '').trim().toLowerCase()));
      let copyName = `${full.flow_name} (Copy)`;
      let n = 2;
      while (existingNames.has(copyName.toLowerCase())) {
        copyName = `${full.flow_name} (Copy ${n++})`;
      }
      const createRes = await fetch(`${API_BASE_URL}/state-flows`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          flow_name: copyName,
          folder_name: String(full.folder_name || '').trim(),
          description: full.description || '',
          is_main: false,
          states: full.states || [],
          edges: full.edges || [],
          variables: full.variables || [],
          properties: full.properties || {},
        }),
      });
      if (!createRes.ok) {
        const err = await createRes.json().catch(() => ({}));
        showToast(err.detail || 'Failed to duplicate flow');
        return;
      }
      const created = await createRes.json();
      await loadFolders();
      await fetchFlows();
      if (created?.id) {
        const newFlowRes = await fetch(`${API_BASE_URL}/state-flows/${created.id}`);
        if (newFlowRes.ok) loadFlow(await newFlowRes.json());
      }
      showToast(`Duplicated as "${copyName}"`);
    } catch {
      showToast('Failed to duplicate flow');
    }
  };

  return (
      <Box sx={{
        width: leftPanelCollapsed ? 48 : 280, transition: 'width 0.18s ease', bgcolor: '#1a1a2e', borderRight: '1px solid #2d2d44',
        display: 'flex', flexDirection: 'column', mt: 0, overflow: 'hidden',
      }}>
        {leftPanelCollapsed ? (
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', pt: 1, gap: 1 }}>
            <Tooltip title="Expand Workflow Panel" placement="right">
              <IconButton size="small" onClick={() => setLeftPanelCollapsed(false)} sx={{ color: '#e2e8f0', bgcolor: '#252538', p: 0.5, mb: 0.5, '&:hover': { bgcolor: '#4f46e5', color: '#fff' } }}>
                <ChevronRight sx={{ fontSize: 18 }} />
              </IconButton>
            </Tooltip>
            {[
              { idx: 0, icon: <AccountTree sx={{ fontSize: 18 }} />, label: 'Flows' },
              { idx: 1, icon: <ViewModule sx={{ fontSize: 18 }} />, label: 'Components' },
              { idx: 2, icon: <InsertDriveFile sx={{ fontSize: 18 }} />, label: 'Templates' },
              { idx: 3, icon: <Storage sx={{ fontSize: 18 }} />, label: 'Connectors' },
              { idx: 4, icon: <DataObject sx={{ fontSize: 18 }} />, label: 'Variables' },
            ].map((t) => (
              <Tooltip key={t.idx} title={t.label} placement="right">
                <IconButton
                  size="small"
                  onClick={() => { setSidebarTab(t.idx); setLeftPanelCollapsed(false); }}
                  sx={{
                    width: 34, height: 34, borderRadius: 1.5, color: sidebarTab === t.idx ? '#c4b5fd' : '#94a3b8',
                    bgcolor: sidebarTab === t.idx ? 'rgba(139,92,246,0.28)' : 'transparent',
                    border: sidebarTab === t.idx ? '1px solid #8b5cf6' : '1px solid transparent',
                    '&:hover': { bgcolor: '#252538' },
                  }}
                >
                  {t.icon}
                </IconButton>
              </Tooltip>
            ))}
          </Box>
        ) : (<>
        {/* Sidebar Tabs */}
        <Box>
          <Tabs 
            value={sidebarTab} 
            onChange={(_, v) => setSidebarTab(v)}
            variant="fullWidth"
            sx={{
              minHeight: 48,
              '& .MuiTab-root': { 
                color: '#707090', 
                minHeight: 48, 
                fontSize: 28,
                textTransform: 'none',
                px: 0,
                py: 0.5,
                minWidth: 40,
                '&.Mui-selected': { color: '#8b5cf6' } 
              },
              '& .MuiTabs-indicator': { bgcolor: '#8b5cf6', height: 3 },
            }}
          >
            <Tooltip title="Flows" arrow><Tab label="🔄" /></Tooltip>
            <Tooltip title="Components" arrow><Tab label="📦" /></Tooltip>
            <Tooltip title="Templates" arrow><Tab label="📋" /></Tooltip>
            <Tooltip title="Connectors" arrow><Tab label="🔌" /></Tooltip>
            <Tooltip title="Variables" arrow><Tab label="📊" /></Tooltip>
          </Tabs>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 1, borderBottom: '1px solid #2d2d44', bgcolor: '#1a1a2e' }}>
            <Box sx={{ width: 24 }} />
            <Typography sx={{ 
            textAlign: 'center', 
            fontSize: 12, 
            fontWeight: 600,
            color: '#8b5cf6',
            py: 0.5,
            
          }}>
            {sidebarTab === 0 ? '🔄 Flows' : 
             sidebarTab === 1 ? '📦 Components' : 
             sidebarTab === 2 ? '📋 Templates' : 
             sidebarTab === 3 ? '🔌 Connectors' : 
             '📊 Variables'}
          </Typography>
            <Tooltip title="Snooze panel to left">
              <IconButton size="small" onClick={() => setLeftPanelCollapsed(true)} sx={{ color: '#94a3b8', p: 0.25, '&:hover': { color: '#fff', bgcolor: 'rgba(99,102,241,0.25)' } }}>
                <ChevronLeft sx={{ fontSize: 16 }} />
              </IconButton>
            </Tooltip>
          </Box>
        </Box>

        {/* Tab Content */}
        <Box sx={{ flex: 1, overflowY: 'auto', p: 2 }}>
          {/* Components Tab */}
          {sidebarTab === 1 && (
            <>
              <TextField
                size="small" fullWidth placeholder="Search components..."
                value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
                InputProps={{ startAdornment: <Search sx={{ color: '#707090', mr: 1 }} /> }}
                sx={{
                  mb: 2,
                  '& .MuiOutlinedInput-root': {
                    bgcolor: '#252538', color: '#e0e0e0',
                    '& fieldset': { borderColor: '#3d3d54' },
                    '&:hover fieldset': { borderColor: '#6366f1' },
                  },
                }}
              />

              <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1, mb: 1.5 }}>
                <Typography
                  onClick={() => setCollapsedCategories(saveCollapsed(Object.fromEntries(componentCategories.map(c => [c.id, false]))))}
                  sx={{ fontSize: 10, color: '#8b5cf6', cursor: 'pointer', '&:hover': { textDecoration: 'underline' } }}
                >
                  Expand all
                </Typography>
                <Typography sx={{ fontSize: 10, color: '#4b4b6b' }}>|</Typography>
                <Typography
                  onClick={() => setCollapsedCategories(saveCollapsed(Object.fromEntries(componentCategories.map(c => [c.id, true]))))}
                  sx={{ fontSize: 10, color: '#8b5cf6', cursor: 'pointer', '&:hover': { textDecoration: 'underline' } }}
                >
                  Collapse all
                </Typography>
              </Box>

              {filteredCategories.map(category => {
                const isCollapsed = !searchQuery.trim() && !!collapsedCategories[category.id];
                return (
                <Box key={category.id} sx={{ mb: isCollapsed ? 1.25 : 2.5 }}>
                  <Box
                    onClick={() => toggleCategory(category.id)}
                    sx={{
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                      cursor: 'pointer', py: 0.6, px: 0.75, mb: isCollapsed ? 0 : 1,
                      borderRadius: 1, userSelect: 'none',
                      bgcolor: '#1e1e30', border: '1px solid #2d2d44',
                      '&:hover': { borderColor: '#6366f1', bgcolor: '#252538' },
                    }}
                  >
                    <Typography sx={{ fontSize: 10, textTransform: 'uppercase', color: '#a0a0c0', fontWeight: 600 }}>
                      {category.title} ({category.items.length})
                    </Typography>
                    <Typography sx={{ fontSize: 11, color: '#8b5cf6', fontWeight: 700, lineHeight: 1 }}>
                      {isCollapsed ? '▸' : '▾'}
                    </Typography>
                  </Box>
                  {!isCollapsed && category.items.map(component => (
                    <Box
                      key={component.type}
                      draggable
                      onDragStart={(e) => handleDragStart(e, component.type)}
                      sx={{
                        background: 'linear-gradient(135deg, #252538 0%, #2a2a3e 100%)',
                        border: '1px solid #3d3d54', borderRadius: 1, p: 1.5, mb: 1,
                        display: 'flex', alignItems: 'center', gap: 1.5, cursor: 'grab',
                        transition: 'all 0.2s',
                        '&:hover': {
                          background: 'linear-gradient(135deg, #2d2d44 0%, #323246 100%)',
                          borderColor: '#6366f1', transform: 'translateX(4px)',
                          boxShadow: '0 2px 8px rgba(99, 102, 241, 0.2)',
                        },
                        '&:active': { cursor: 'grabbing' },
                      }}
                    >
                      <Box sx={{
                        width: 32, height: 32, background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                        borderRadius: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: 16, flexShrink: 0,
                      }}>
                        {renderComponentIcon(component, 17)}
                      </Box>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e0e0e0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {component.name}
                        </Typography>
                        <Typography sx={{ fontSize: 10, color: '#707090', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {component.description}
                        </Typography>
                      </Box>
                    </Box>
                  ))}
                </Box>
                );
              })}
            </>
          )}

          {/* Templates Tab */}
          {sidebarTab === 2 && (
            <>
              <Typography sx={{ fontSize: 11, color: '#6366f1', fontWeight: 600, mb: 2 }}>
                📋 Available templates ({templates.length})
              </Typography>
              
              {templates.length === 0 ? (
                <Box sx={{ textAlign: 'center', py: 4, color: '#707090' }}>
                  <Typography sx={{ fontSize: 32, mb: 1 }}>📋</Typography>
                  <Typography sx={{ fontSize: 12 }}>No templates</Typography>
                </Box>
              ) : (
                templates.map((template) => {
                  // Get the best display name available - prioritize name fields over state_type
                  const displayName = template.name || template.name_he || template.display_name || template.state_type;
                  
                  return (
                    <Box
                      key={template.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('template', JSON.stringify({
                          ...template,
                          displayName, // Include the resolved display name
                        }));
                        setDraggedType(`template:${template.id}`);
                      }}
                      sx={{
                        background: 'linear-gradient(135deg, #252538 0%, #2a2a3e 100%)',
                        border: '1px solid #3d3d54', borderRadius: 1, p: 1.5, mb: 1,
                        display: 'flex', alignItems: 'center', gap: 1.5, cursor: 'grab',
                        transition: 'all 0.2s',
                        '&:hover': {
                          background: 'linear-gradient(135deg, #2d2d44 0%, #323246 100%)',
                          borderColor: '#22c55e', transform: 'translateX(4px)',
                          boxShadow: '0 2px 8px rgba(34, 197, 94, 0.2)',
                        },
                      }}
                    >
                      <Box sx={{
                        width: 32, height: 32, 
                        background: template.template_type === 'api_based' 
                          ? 'linear-gradient(135deg, #3b82f6, #60a5fa)'
                          : template.template_type === 'value_based'
                          ? 'linear-gradient(135deg, #f59e0b, #fbbf24)'
                          : 'linear-gradient(135deg, #22c55e, #4ade80)',
                        borderRadius: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: 16, flexShrink: 0,
                      }}>
                        {getTemplateIcon(template.template_type)}
                      </Box>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e0e0e0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {displayName}
                        </Typography>
                        <Typography sx={{ fontSize: 10, color: '#707090' }}>
                          {template.template_type.replace('_', ' ')}
                        </Typography>
                      </Box>
                    </Box>
                  );
                })
              )}
            </>
          )}

          {/* Flows Tab */}
          {sidebarTab === 0 && (() => {
            const allFolderNames = Array.from(new Set([
              ...folders,
              ...flows.map((f: any) => String(f.folder_name || '').trim()).filter(Boolean),
            ])).sort((a, b) => a.localeCompare(b));
            const unfiledFlows = flows.filter((f: any) => !String(f.folder_name || '').trim());

            const renderFlowCard = (flow: any, indented = false) => (
              <Box
                key={flow.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('flow', JSON.stringify(flow));
                  e.dataTransfer.setData('application/x-loadai-flow-id', String(flow.id));
                  setDraggedType(`flow:${flow.id}`);
                }}
                onClick={() => loadFlow(flow)}
                sx={{
                  ml: indented ? 1.5 : 0,
                  background: selectedFlow?.id === flow.id
                    ? 'linear-gradient(135deg, #2d4a2d 0%, #1a3a1a 100%)'
                    : 'linear-gradient(135deg, #252538 0%, #2a2a3e 100%)',
                  border: selectedFlow?.id === flow.id ? '1px solid #22c55e' : '1px solid #3d3d54',
                  borderRadius: 1, p: indented ? 1.1 : 1.35, mb: 0.85,
                  display: 'flex', alignItems: 'center', gap: 1.1, cursor: 'pointer', transition: 'all 0.16s ease',
                  '&:hover': { background: 'linear-gradient(135deg, #2d2d44 0%, #323246 100%)', borderColor: '#f59e0b', transform: 'translateX(3px)' },
                }}
              >
                <Box sx={{
                  width: indented ? 26 : 30, height: indented ? 26 : 30,
                  background: flow.is_main ? 'linear-gradient(135deg, #f59e0b, #fbbf24)' : 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                  borderRadius: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: indented ? 13 : 15, flexShrink: 0,
                }}>
                  {flow.is_main ? <Star sx={{ fontSize: 16, color: '#1e1b4b' }} /> : <AccountTree sx={{ fontSize: 15, color: '#fff' }} />}
                </Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e0e0e0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {flow.flow_name}
                    </Typography>
                    {flow.is_main && <Chip label="Main" size="small" sx={{ bgcolor: '#f59e0b', color: '#000', height: 15, fontSize: 8 }} />}
                  </Box>
                  <Typography sx={{ fontSize: 10, color: '#707090' }}>Click to load | Drag to canvas or folder</Typography>
                </Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, flexShrink: 0 }}>
                  <Tooltip title="Duplicate flow">
                    <IconButton size="small" onClick={(e) => { e.stopPropagation(); setConfirmFlowAction({ type: 'duplicate', flow }); }}
                      sx={{ color: '#94a3b8', p: 0.35, '&:hover': { color: '#38bdf8', bgcolor: 'rgba(56,189,248,0.16)' } }}>
                      <ContentCopy sx={{ fontSize: 14 }} />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title="Move to folder">
                    <IconButton size="small" onClick={(e) => { e.stopPropagation(); setMoveMenuAnchor({ el: e.currentTarget, flow }); }}
                      sx={{ color: '#94a3b8', p: 0.35, '&:hover': { color: '#c4b5fd', bgcolor: 'rgba(139,92,246,0.18)' } }}>
                      <DriveFileMove sx={{ fontSize: 15 }} />
                    </IconButton>
                  </Tooltip>
                </Box>
              </Box>
            );
            return (
              <>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.5 }}>
                  <Typography sx={{ fontSize: 11, color: '#6366f1', fontWeight: 600 }}>Project flows ({flows.length})</Typography>
                  <Chip label={`${allFolderNames.length} folders`} size="small" sx={{ height: 18, fontSize: 10, bgcolor: '#252538', color: '#a5b4fc' }} />
                </Box>
                {selectedFlow && (
                  <Box sx={{ mb: 1.5, p: 1.25, bgcolor: '#252538', borderRadius: 1, border: '1px solid #22c55e' }}>
                    <Typography sx={{ fontSize: 10, color: '#22c55e', fontWeight: 600 }}>
                      Current flow {selectedFlow.folder_name ? `? ${selectedFlow.folder_name}` : ''}
                    </Typography>
                    <Typography sx={{ fontSize: 12.5, color: '#e0e0e0', fontWeight: 600 }}>{selectedFlow.flow_name}</Typography>
                  </Box>
                )}
                <Box sx={{ display: 'flex', gap: 0.75, mb: 1.5 }}>
                  <Button fullWidth size="small" variant="contained" onClick={() => createNewFlow()} startIcon={<Add />}
                    sx={{ background: 'linear-gradient(135deg, #6366f1, #8b5cf6)', fontSize: 11, textTransform: 'none', fontWeight: 600 }}>
                    New flow
                  </Button>
                  <Tooltip title="New Folder">
                    <Button size="small" variant="outlined" onClick={() => { setCreatingFolder((v) => !v); setNewFolderName(''); }}
                      sx={{ minWidth: 38, px: 1, borderColor: '#4f46e5', color: '#c4b5fd', bgcolor: 'rgba(99,102,241,0.12)' }}>
                      <CreateNewFolder sx={{ fontSize: 17 }} />
                    </Button>
                  </Tooltip>
                </Box>
                {creatingFolder && (
                  <Box sx={{ display: 'flex', gap: 0.5, mb: 1.5, p: 0.75, bgcolor: '#222238', borderRadius: 1, border: '1px solid #6366f1' }}>
                    <TextField size="small" fullWidth autoFocus placeholder="Folder name..." value={newFolderName}
                      onChange={(e) => setNewFolderName(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') handleCreateFolder(); if (e.key === 'Escape') setCreatingFolder(false); }}
                      sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#141428', color: '#f8fafc', fontSize: 12 }, '& input': { py: 0.55, px: 1 } }} />
                    <Button size="small" variant="contained" onClick={handleCreateFolder} sx={{ bgcolor: '#22c55e', fontSize: 11, minWidth: 52, textTransform: 'none' }}>Add</Button>
                  </Box>
                )}
                <Divider sx={{ borderColor: '#3d3d54', mb: 1.5 }} />
                {allFolderNames.map((fname) => {
                  const folderFlows = flows.filter((f: any) => String(f.folder_name || '').trim() === fname);
                  const isOpen = expandedFolders[fname] ?? false;
                  const isDropTarget = dragOverFolder === fname;
                  return (
                    <Box key={fname} sx={{ mb: 1.25 }}>
                      <Box
                        onDragOver={(e) => { e.preventDefault(); setDragOverFolder(fname); }}
                        onDragLeave={() => setDragOverFolder((cur) => (cur === fname ? null : cur))}
                        onDrop={(e) => {
                          e.preventDefault(); setDragOverFolder(null);
                          const fid = Number(e.dataTransfer.getData('application/x-loadai-flow-id'));
                          if (fid) moveFlowToFolder(fid, fname);
                        }}
                        onClick={() => setExpandedFolders({ [fname]: !isOpen })}
                        sx={{
                          display: 'flex', alignItems: 'center', gap: 0.6, px: 0.85, py: 0.65, mb: isOpen ? 0.75 : 0,
                          borderRadius: 1, cursor: 'pointer', userSelect: 'none',
                          bgcolor: isDropTarget ? 'rgba(99,102,241,0.28)' : '#202036',
                          border: isDropTarget ? '1px dashed #818cf8' : '1px solid #353552',
                          '&:hover': { borderColor: '#6366f1', bgcolor: '#262640' },
                        }}
                      >
                        {isOpen ? <ExpandMore sx={{ fontSize: 15, color: '#94a3b8' }} /> : <ChevronRightIcon sx={{ fontSize: 15, color: '#94a3b8' }} />}
                        {isOpen ? <FolderOpen sx={{ fontSize: 16, color: '#f59e0b' }} /> : <Folder sx={{ fontSize: 16, color: '#f59e0b' }} />}
                        {renamingFolder === fname ? (
                          <TextField size="small" fullWidth autoFocus value={renameFolderVal} onClick={(e) => e.stopPropagation()}
                            onChange={(e) => setRenameFolderVal(e.target.value)}
                            onBlur={() => handleRenameFolder(fname)}
                            onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') handleRenameFolder(fname); if (e.key === 'Escape') setRenamingFolder(null); }}
                            sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#141428', color: '#fff', fontSize: 11.5 }, '& input': { py: 0.25, px: 0.75 } }} />
                        ) : (
                          <>
                            <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e2e8f0', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {fname}
                            </Typography>
                            <Chip label={folderFlows.length} size="small" sx={{ height: 16, fontSize: 9.5, bgcolor: '#2d2d4a', color: '#cbd5e1' }} />
                            <IconButton size="small" onClick={(e) => { e.stopPropagation(); setRenamingFolder(fname); setRenameFolderVal(fname); }} sx={{ p: 0.2, color: '#94a3b8', '&:hover': { color: '#a5b4fc' } }}>
                              <Edit sx={{ fontSize: 13 }} />
                            </IconButton>
                            <IconButton size="small" onClick={(e) => { e.stopPropagation(); handleDeleteFolder(fname); }} sx={{ p: 0.2, color: '#94a3b8', '&:hover': { color: '#f87171' } }}>
                              <Delete sx={{ fontSize: 13 }} />
                            </IconButton>
                          </>
                        )}
                      </Box>
                      {isOpen && (folderFlows.length === 0 ? (
                        <Typography sx={{ ml: 2, mb: 0.5, fontSize: 10.5, color: '#64748b', fontStyle: 'italic' }}>Empty folder ? drag a flow here</Typography>
                      ) : folderFlows.map((fl: any) => renderFlowCard(fl, true)))}
                    </Box>
                  );
                })}
                <Box
                  onDragOver={(e) => { e.preventDefault(); setDragOverFolder('__root__'); }}
                  onDragLeave={() => setDragOverFolder((cur) => (cur === '__root__' ? null : cur))}
                  onDrop={(e) => {
                    e.preventDefault(); setDragOverFolder(null);
                    const fid = Number(e.dataTransfer.getData('application/x-loadai-flow-id'));
                    if (fid) moveFlowToFolder(fid, '');
                  }}
                  sx={{ borderRadius: 1, p: dragOverFolder === '__root__' ? 0.75 : 0, border: dragOverFolder === '__root__' ? '1px dashed #818cf8' : 'none' }}
                >
                  {allFolderNames.length > 0 && (
                    <Typography sx={{ fontSize: 10.5, fontWeight: 600, color: '#94a3b8', textTransform: 'uppercase', mb: 0.75 }}>
                      Unfiled ({unfiledFlows.length})
                    </Typography>
                  )}
                  {flowsLoading && flows.length === 0 ? (
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                      {[0, 1, 2, 3].map((i) => (
                        <Box key={i} sx={{ p: 1.35, bgcolor: '#222238', border: '1px solid #32324e', borderRadius: 1, display: 'flex', alignItems: 'center', gap: 1.25 }}>
                          <Skeleton variant="rounded" width={30} height={30} sx={{ bgcolor: 'rgba(139,92,246,0.22)' }} />
                          <Box sx={{ flex: 1 }}>
                            <Skeleton variant="text" width="68%" height={18} sx={{ bgcolor: 'rgba(226,232,240,0.12)' }} />
                            <Skeleton variant="text" width="45%" height={14} sx={{ bgcolor: 'rgba(148,163,184,0.1)' }} />
                          </Box>
                        </Box>
                      ))}
                    </Box>
                  ) : flows.length === 0 ? (
                    <Box sx={{ textAlign: 'center', py: 4, color: '#707090' }}>
                      <AccountTree sx={{ fontSize: 30, mb: 1, color: '#6366f1', opacity: 0.7 }} />
                      <Typography sx={{ fontSize: 12 }}>No flows yet</Typography>
                    </Box>
                  ) : unfiledFlows.map((fl: any) => renderFlowCard(fl, false))}
                </Box>
                <Menu anchorEl={moveMenuAnchor?.el || null} open={Boolean(moveMenuAnchor)} onClose={() => setMoveMenuAnchor(null)}
                  PaperProps={{ sx: { bgcolor: '#1e1e36', color: '#e2e8f0', border: '1px solid #334155', minWidth: 170 } }}>
                  <MenuItem disabled={!moveMenuAnchor?.flow?.folder_name}
                    onClick={() => { const fl = moveMenuAnchor?.flow; setMoveMenuAnchor(null); if (fl) setConfirmFlowAction({ type: 'move', flow: fl, targetFolder: '' }); }}
                    sx={{ fontSize: 12 }}>Unfiled (Root)</MenuItem>
                  {allFolderNames.map((fn) => (
                    <MenuItem key={fn} selected={moveMenuAnchor?.flow?.folder_name === fn}
                      onClick={() => { const fl = moveMenuAnchor?.flow; setMoveMenuAnchor(null); if (fl) setConfirmFlowAction({ type: 'move', flow: fl, targetFolder: fn }); }}
                      sx={{ fontSize: 12 }}>{fn}</MenuItem>
                  ))}
                </Menu>
                <Dialog
                  open={Boolean(confirmFlowAction)}
                  onClose={() => setConfirmFlowAction(null)}
                  PaperProps={{ sx: { bgcolor: '#18192c', color: '#f8fafc', border: '1px solid #35385c', borderRadius: 2.5, minWidth: 360 } }}
                >
                  <DialogTitle sx={{ fontSize: 15, fontWeight: 700, pb: 1, color: '#f8fafc' }}>
                    {confirmFlowAction?.type === 'duplicate' ? 'Duplicate Workflow?' : 'Move Workflow to Folder?'}
                  </DialogTitle>
                  <DialogContent sx={{ pb: 1.5 }}>
                    {confirmFlowAction?.type === 'duplicate' ? (
                      <Typography sx={{ fontSize: 13, color: '#cbd5e1' }}>
                        Create a copy of <strong style={{ color: '#38bdf8' }}>{confirmFlowAction?.flow?.flow_name}</strong>?
                      </Typography>
                    ) : (
                      <Typography sx={{ fontSize: 13, color: '#cbd5e1' }}>
                        Move <strong style={{ color: '#a5b4fc' }}>{confirmFlowAction?.flow?.flow_name}</strong> to{' '}
                        <strong style={{ color: '#fbbf24' }}>{confirmFlowAction?.targetFolder || 'Unfiled (Root)'}</strong>?
                      </Typography>
                    )}
                  </DialogContent>
                  <DialogActions sx={{ px: 2.5, pb: 2, gap: 1 }}>
                    <Button size="small" onClick={() => setConfirmFlowAction(null)} sx={{ color: '#94a3b8', textTransform: 'none' }}>
                      Cancel
                    </Button>
                    <Button
                      size="small"
                      variant="contained"
                      onClick={() => {
                        const act = confirmFlowAction;
                        setConfirmFlowAction(null);
                        if (!act) return;
                        if (act.type === 'duplicate') {
                          duplicateFlow(act.flow);
                        } else if (act.flow?.id) {
                          moveFlowToFolder(act.flow.id, act.targetFolder ?? '');
                        }
                      }}
                      sx={{
                        textTransform: 'none',
                        fontWeight: 600,
                        bgcolor: confirmFlowAction?.type === 'duplicate' ? '#0284c7' : '#6366f1',
                        '&:hover': { bgcolor: confirmFlowAction?.type === 'duplicate' ? '#0369a1' : '#4f46e5' },
                      }}
                    >
                      {confirmFlowAction?.type === 'duplicate' ? 'Duplicate' : 'Move'}
                    </Button>
                  </DialogActions>
                </Dialog>
              </>
            );
          })()}

          {/* Connectors Tab */}
          {sidebarTab === 3 && <ConnectorsSidebarTab onDragStart={handleDragStart} />}

          {/* Variables Tab - Split into two halves */}
          {sidebarTab === 4 && (
            <Box sx={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 180px)', overflow: 'hidden' }}>
                            {/* Upper Half - Variables */}
              <Box sx={{ flex: simChatMinimized ? '1 1 0' : '0 0 52%', minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                {(() => {
                  const wfVars = selectedFlow ? flowVariables : Array.from(new Map(flows.flatMap(fl => { let v: any = fl.variables; while (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = []; } } return Array.isArray(v) ? v : []; }).filter((v: any) => v?.name).map((v: any) => [v.name, v])).values());
                  const list = variableScope === 'global' ? globalVariables : wfVars;
                  const updateVar = async (oldName: string, updated: FlowVariable | null) => {
                    const apply = (arr: FlowVariable[]) => updated ? arr.map(x => x.name === oldName ? updated : x) : arr.filter(x => x.name !== oldName);
                    if (variableScope === 'global') {
                      const next = apply(globalVariables); setGlobalVariables(next);
                      await fetch(`${API_BASE_URL}/api/variables`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ variables: next }) });
                    } else if (selectedFlow) {
                      const next = apply(flowVariables); setFlowVariables(next);
                      await fetch(`${API_BASE_URL}/state-flows/${selectedFlow.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ variables: next }) });
                    } else {
                      for (const fl of flows) {
                        let v: any = fl.variables; while (typeof v === 'string') { try { v = JSON.parse(v); } catch { v = []; } }
                        if (Array.isArray(v) && v.some((x: any) => x?.name === oldName))
                          await fetch(`${API_BASE_URL}/state-flows/${fl.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ variables: apply(v) }) });
                      }
                      fetchFlows();
                    }
                    setEditingVarIndex(null);
                  };
                  return (<>
                    <Box sx={{ display: 'flex', gap: 0.5, mb: 0.75 }}>
                      <Button size="small" fullWidth variant={variableScope === 'workflow' ? 'contained' : 'outlined'} onClick={() => { setVariableScope('workflow'); setEditingVarIndex(null); }} sx={{ fontSize: 12, fontWeight: 600, textTransform: 'none', bgcolor: variableScope === 'workflow' ? '#6366f1' : 'transparent', borderColor: '#4a4a6a', color: '#e2e8f0' }}>Workflow ({wfVars.length})</Button>
                      <Button size="small" fullWidth variant={variableScope === 'global' ? 'contained' : 'outlined'} onClick={() => { setVariableScope('global'); setEditingVarIndex(null); }} sx={{ fontSize: 12, fontWeight: 600, textTransform: 'none', bgcolor: variableScope === 'global' ? '#0ea5e9' : 'transparent', borderColor: '#4a4a6a', color: '#e2e8f0' }}>Global ({globalVariables.length})</Button>
                    </Box>
                    <Box sx={{ display: 'flex', gap: 0.5, mb: 0.75, flexShrink: 0 }}>
                      <Button size="small" variant="contained" startIcon={<Add sx={{ fontSize: 15 }} />} onClick={() => setShowAddVar(s => !s)} sx={{ flex: '0 0 auto', fontSize: 11.5, fontWeight: 700, textTransform: 'none', bgcolor: variableScope === 'global' ? '#0284c7' : '#4f46e5', '&:hover': { bgcolor: variableScope === 'global' ? '#0369a1' : '#4338ca' } }}>Add</Button>
                      <Button size="small" fullWidth variant="outlined" onClick={() => { loadGlobalVariables(); setVarManagerOpen(true); }} sx={{ fontSize: 11.5, fontWeight: 700, textTransform: 'none', color: '#a5b4fc', borderColor: '#4f46e5', bgcolor: 'rgba(99,102,241,0.12)' }}>Manage All ({wfVars.length + globalVariables.length})</Button>
                    </Box>
                    {showAddVar && (
                      <Box sx={{ bgcolor: '#1e1e36', border: '1px solid #6366f1', borderRadius: 1.5, p: 1, mb: 0.75, display: 'flex', flexDirection: 'column', gap: 0.6, flexShrink: 0 }}>
                        <Typography sx={{ fontSize: 11, fontWeight: 700, color: variableScope === 'global' ? '#38bdf8' : '#a5b4fc' }}>New {variableScope === 'global' ? 'Global' : 'Workflow'} Variable</Typography>
                        <TextField size="small" fullWidth placeholder="Variable name" value={addVarName} onChange={e => setAddVarName(e.target.value)} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#141428', color: '#f8fafc', fontSize: 12.5 } }} />
                        <FormControl fullWidth size="small"><Select value={addVarType} onChange={e => setAddVarType(e.target.value as FlowVariable['type'])} sx={{ bgcolor: '#141428', color: '#f8fafc', fontSize: 12.5 }}>{VARIABLE_TYPES.map(t => <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>)}</Select></FormControl>
                        <TextField size="small" fullWidth placeholder="Default value" value={addVarDefault} onChange={e => setAddVarDefault(e.target.value)} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#141428', color: '#f8fafc', fontSize: 12.5 } }} />
                        <Box sx={{ display: 'flex', gap: 0.5 }}>
                          <Button size="small" fullWidth variant="contained" onClick={async () => {
                            const nm = addVarName.trim(); if (!nm) return;
                            const item: FlowVariable = { name: nm, type: addVarType, defaultValue: addVarDefault, currentValue: addVarDefault };
                            if (variableScope === 'global') {
                              const next = [...globalVariables.filter(x => x.name !== nm), item]; setGlobalVariables(next);
                              await fetch(`${API_BASE_URL}/api/variables`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ variables: next }) });
                            } else if (selectedFlow) {
                              const next = [...flowVariables.filter(x => x.name !== nm), item]; setFlowVariables(next);
                              await fetch(`${API_BASE_URL}/state-flows/${selectedFlow.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ variables: next }) });
                            } else { showToast('Select or save a workflow first to add a workflow variable.'); return; }
                            setAddVarName(''); setAddVarDefault(''); setShowAddVar(false);
                          }} sx={{ bgcolor: '#22c55e', fontSize: 11.5, textTransform: 'none' }}>Save</Button>
                          <Button size="small" fullWidth variant="outlined" onClick={() => setShowAddVar(false)} sx={{ color: '#cbd5e1', borderColor: '#4a4a6a', fontSize: 11.5, textTransform: 'none' }}>Cancel</Button>
                        </Box>
                      </Box>
                    )}
                    <Box sx={{ flex: 1, overflowY: 'auto', pr: 0.25 }}>
                      {list.length === 0 ? <Typography sx={{ fontSize: 12, color: '#94a3b8', textAlign: 'center', py: 2 }}>No variables in this scope</Typography> : list.map((v, idx) => {
                        const usedFlows = Array.from(new Set([...(variableUsage[v.name] || []).map(u => u.flow_name), ...flows.filter(fl => JSON.stringify(fl.states || '').includes(v.name)).map(fl => fl.flow_name)]));
                        return (<Box key={idx} sx={{ bgcolor: '#252538', border: '1px solid #3d3d54', borderRadius: 1.5, p: 1, mb: 0.75 }}>
                          {editingVarIndex === idx ? (<Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.6 }}>
                            <TextField size="small" fullWidth value={editVarName} onChange={e => setEditVarName(e.target.value)} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#141428', color: '#f8fafc', fontSize: 12.5 } }} />
                            <FormControl fullWidth size="small"><Select value={editVarType} onChange={e => setEditVarType(e.target.value as FlowVariable['type'])} sx={{ bgcolor: '#141428', color: '#f8fafc', fontSize: 12.5 }}>{VARIABLE_TYPES.map(t => <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>)}</Select></FormControl>
                            <TextField size="small" fullWidth placeholder="Default value" value={editVarDefault} onChange={e => setEditVarDefault(e.target.value)} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#141428', color: '#f8fafc', fontSize: 12.5 } }} />
                            <Box sx={{ display: 'flex', gap: 0.5 }}>
                              <Button size="small" fullWidth variant="contained" onClick={() => editVarName.trim() && updateVar(v.name, { name: editVarName.trim(), type: editVarType, defaultValue: editVarDefault, currentValue: editVarDefault })} sx={{ bgcolor: '#22c55e', fontSize: 11.5, textTransform: 'none' }}>Save</Button>
                              <Button size="small" fullWidth variant="outlined" onClick={() => setEditingVarIndex(null)} sx={{ color: '#cbd5e1', borderColor: '#4a4a6a', fontSize: 11.5, textTransform: 'none' }}>Cancel</Button>
                            </Box>
                          </Box>) : (<>
                            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 0.5 }}>
                              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}><Typography sx={{ fontSize: 12.5, fontWeight: 700, color: '#f8fafc', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.name}</Typography><Chip label={v.type || 'string'} size="small" sx={{ height: 18, fontSize: 10, bgcolor: '#475569', color: '#fff' }} /></Box>
                              <Box sx={{ display: 'flex', flexShrink: 0 }}><IconButton size="small" onClick={() => { setEditingVarIndex(idx); setEditVarName(v.name); setEditVarType(v.type || 'string'); setEditVarDefault(v.defaultValue || ''); }} sx={{ color: '#a78bfa', p: 0.3 }}><Edit sx={{ fontSize: 14 }} /></IconButton><IconButton size="small" onClick={() => updateVar(v.name, null)} sx={{ color: '#f87171', p: 0.3 }}><Delete sx={{ fontSize: 14 }} /></IconButton></Box>
                            </Box>
                            <Typography sx={{ fontSize: 11.5, color: v.currentValue ? '#4ade80' : '#cbd5e1', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', my: 0.35 }}>= "{v.currentValue || v.defaultValue || '(empty)'}"</Typography>
                            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.4, alignItems: 'center' }}><Typography sx={{ fontSize: 11, color: '#94a3b8' }}>{usedFlows.length ? 'Used in:' : 'Unused'}</Typography>{usedFlows.map((fn, i) => <Chip key={i} label={fn} size="small" sx={{ height: 18, fontSize: 10, bgcolor: variableScope === 'global' ? 'rgba(14,165,233,0.18)' : 'rgba(99,102,241,0.18)', color: variableScope === 'global' ? '#7dd3fc' : '#c7d2fe' }} />)}</Box>
                          </>)}
                        </Box>);
                      })}
                    </Box></>); })()}
              </Box>


              {/* Divider Line */}
              <Divider sx={{ borderColor: '#6366f1', my: 0.5, flexShrink: 0 }} />

              {/* Lower Half - Chat - Fixed height, no growth */}
              <Box sx={{ flex: simChatMinimized ? '0 0 auto' : '1 1 0', height: simChatMinimized ? 36 : 'auto', flexShrink: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: simChatMinimized ? 0 : 0.5 }}>
                  <Typography sx={{ fontSize: 11, color: '#6366f1', fontWeight: 600 }}>
                    💬 Simulation chat
                  </Typography>
                  {chatMessages.length > 0 && (
                    <IconButton size="small" onClick={clearChat} sx={{ color: '#707090', p: 0.25 }}>
                      <Delete sx={{ fontSize: 14 }} />
                    </IconButton>
                  )}
                  <IconButton size="small" onClick={() => setSimChatMinimized(m => !m)} title={simChatMinimized ? 'Expand Simulation Chat' : 'Minimize Simulation Chat'} sx={{ ml: 'auto', color: '#e2e8f0', bgcolor: '#252538', p: 0.25, '&:hover': { color: '#f8fafc' } }}>{simChatMinimized ? <KeyboardArrowUp sx={{ fontSize: 16 }} /> : <KeyboardArrowDown sx={{ fontSize: 16 }} />}</IconButton>
                </Box>
                
                {!simChatMinimized && (<>
                {/* Messages Area - Fixed container with visible scrollbar inside */}
                <Box sx={{ 
                  flex: '1 1 0',
                  minHeight: 0,
                  bgcolor: '#0f0f1e', 
                  borderRadius: 1, 
                  p: 1, 
                  mb: 0.5,
                  overflowY: 'auto',
                  border: '1px solid #3d3d54',
                  // Styled scrollbar inside chat
                  '&::-webkit-scrollbar': {
                    width: 6,
                  },
                  '&::-webkit-scrollbar-track': {
                    background: '#1a1a2e',
                    borderRadius: 3,
                  },
                  '&::-webkit-scrollbar-thumb': {
                    background: '#4a4a6a',
                    borderRadius: 3,
                    '&:hover': {
                      background: '#6366f1',
                    },
                  },
                }}>
                  {chatMessages.length === 0 ? (
                    <Box sx={{ textAlign: 'center', py: 2, color: '#505070' }}>
                      <Typography sx={{ fontSize: 20, mb: 0.5 }}>💬</Typography>
                      <Typography sx={{ fontSize: 10 }}>Type a message to start</Typography>
                    </Box>
                  ) : (
                    chatMessages.map((msg, idx) => (
                      <Box
                        key={`${msg.id}-${idx}`}
                        sx={{
                          display: 'flex',
                          justifyContent: msg.sender === 'user' ? 'flex-end' : 'flex-start',
                          mb: 0.5,
                        }}
                      >
                        <Box
                          sx={{
                            p: 0.75,
                            maxWidth: '85%',
                            borderRadius: 1,
                            bgcolor: msg.sender === 'user' ? '#6366f1' : 
                                     msg.sender === 'system' ? '#3d3d54' : '#252538',
                            color: '#e0e0e0',
                            border: msg.sender !== 'user' ? '1px solid #3d3d54' : 'none',
                          }}
                        >
                          <Typography sx={{ fontSize: 10, whiteSpace: 'pre-wrap', textAlign: 'right' }}>
                            {msg.text}
                          </Typography>
                          {typeof msg.durationMs === 'number' && (
                            <Box sx={{ display: 'flex', justifyContent: 'flex-start', mt: 0.4 }}>
                              <Typography sx={{ fontSize: 9, fontFamily: 'monospace', color: '#93c5fd', bgcolor: 'rgba(15, 23, 42, 0.65)', px: 0.6, py: 0.1, borderRadius: 0.75 }}>
                                ? {msg.durationMs >= 1000 ? `${(msg.durationMs / 1000).toFixed(2)}s` : `${msg.durationMs}ms`}
                              </Typography>
                            </Box>
                          )}
                          
                          {/* Interactive Buttons */}
                          {msg.interactiveType === 'buttons' && msg.options && (
                            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 1 }}>
                              {msg.options.map((opt, idx) => (
                                <Button
                                  key={idx}
                                  size="small"
                                  variant="contained"
                                  onClick={() => {
                                    // Save value to output variable
                                    if (msg.outputVariable) {
                                      setFlowVariables(prev => prev.map(v => 
                                        v.name === msg.outputVariable 
                                          ? { ...v, currentValue: opt.value } 
                                          : v
                                      ));
                                    }
                                    // Add user selection message
                                    const selectionMsg: ChatMessage = {
                                      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                                      sender: 'user',
                                      text: `✓ ${opt.label}`,
                                      timestamp: new Date(),
                                    };
                                    setChatMessages(prev => [...prev, selectionMsg]);
                                  }}
                                  sx={{
                                    bgcolor: '#6366f1',
                                    color: 'white',
                                    fontSize: 10,
                                    py: 0.5,
                                    px: 1.5,
                                    minHeight: 'auto',
                                    textTransform: 'none',
                                    '&:hover': { bgcolor: '#4f46e5' },
                                  }}
                                >
                                  {opt.label}
                                </Button>
                              ))}
                            </Box>
                          )}
                          
                          {/* Interactive Dropdown */}
                          {msg.interactiveType === 'dropdown' && msg.options && (
                            <Box sx={{ mt: 1 }}>
                              <FormControl size="small" fullWidth>
                                <Select
                                  displayEmpty
                                  value=""
                                  onChange={(e) => {
                                    const selectedOpt = msg.options?.find(o => o.value === e.target.value);
                                    if (selectedOpt && msg.outputVariable) {
                                      setFlowVariables(prev => prev.map(v => 
                                        v.name === msg.outputVariable 
                                          ? { ...v, currentValue: selectedOpt.value } 
                                          : v
                                      ));
                                      const selectionMsg: ChatMessage = {
                                        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                                        sender: 'user',
                                        text: `✓ ${selectedOpt.label}`,
                                        timestamp: new Date(),
                                      };
                                      setChatMessages(prev => [...prev, selectionMsg]);
                                    }
                                  }}
                                  sx={{
                                    bgcolor: '#1a1a2e',
                                    color: '#e0e0e0',
                                    fontSize: 10,
                                    '& .MuiOutlinedInput-notchedOutline': { borderColor: '#3d3d54' },
                                    '& .MuiSelect-icon': { color: '#6366f1' },
                                  }}
                                >
                                  <MenuItem value="" disabled>Select from the list...</MenuItem>
                                  {msg.options.map((opt, idx) => (
                                    <MenuItem key={idx} value={opt.value} sx={{ fontSize: 11 }}>
                                      {opt.label}
                                    </MenuItem>
                                  ))}
                                </Select>
                              </FormControl>
                            </Box>
                          )}
                          
                          {/* Date Picker */}
                          {msg.interactiveType === 'date' && (
                            <Box sx={{ mt: 1 }}>
                              <TextField
                                size="small"
                                type="date"
                                fullWidth
                                onChange={(e) => {
                                  if (e.target.value && msg.outputVariable) {
                                    setFlowVariables(prev => prev.map(v => 
                                      v.name === msg.outputVariable 
                                        ? { ...v, currentValue: e.target.value } 
                                        : v
                                    ));
                                    const selectionMsg: ChatMessage = {
                                      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                                      sender: 'user',
                                      text: `📅 ${e.target.value}`,
                                      timestamp: new Date(),
                                    };
                                    setChatMessages(prev => [...prev, selectionMsg]);
                                  }
                                }}
                                sx={{
                                  '& .MuiOutlinedInput-root': {
                                    bgcolor: '#1a1a2e',
                                    color: '#e0e0e0',
                                    fontSize: 10,
                                    '& fieldset': { borderColor: '#3d3d54' },
                                  },
                                  '& .MuiOutlinedInput-input': { color: '#e0e0e0', py: 0.5 },
                                }}
                              />
                            </Box>
                          )}
                        </Box>
                      </Box>
                    ))
                  )}
                  <div ref={chatMessagesEndRef} />
                </Box>
                
                {/* Input Area - Fixed at bottom */}
                <Box sx={{ display: 'flex', gap: 0.5, flexShrink: 0 }}>
                  <TextField
                    size="small"
                    fullWidth
                    placeholder="Type a message..."
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyPress={(e) => e.key === 'Enter' && handleChatSubmit()}
                    sx={{
                      '& .MuiOutlinedInput-root': {
                        bgcolor: '#1a1a2e', color: '#e0e0e0', fontSize: 11,
                        '& fieldset': { borderColor: '#3d3d54' },
                      },
                      '& .MuiOutlinedInput-input': { 
                        color: '#e0e0e0', py: 0.75,
                        '&::placeholder': { color: '#505070' },
                      },
                    }}
                  />
                  <IconButton 
                    size="small" 
                    onClick={handleChatSubmit}
                    sx={{ 
                      bgcolor: '#6366f1', 
                      color: '#fff',
                      '&:hover': { bgcolor: '#5558dd' },
                    }}
                  >
                    <Send sx={{ fontSize: 16 }} />
                  </IconButton>
                </Box>
                </>)}
              </Box>
            </Box>
          )}
        </Box>
        </>)}
      </Box>
  );
}
