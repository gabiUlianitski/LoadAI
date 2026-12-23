import React from 'react';
import {
  Box, Typography, TextField, Button, IconButton, Dialog, DialogTitle, DialogContent,
  DialogActions, Select, MenuItem, FormControl, Divider, InputLabel,
} from '@mui/material';
import { Close } from '@mui/icons-material';
import { showToast } from '../../UiDialogProvider';
import type { FlowData, WorkflowNode } from '../workflowHelpers';

export function WorkflowModals({
  nodes, flowVariables, selectedFlow, setSelectedFlow, newFlowName, setNewFlowName,
  edgeConfigDialogOpen, setEdgeConfigDialogOpen, editingEdge, setEditingEdge, saveEdgeConfig,
  wfPropsOpen, setWfPropsOpen, wfPropsTab, setWfPropsTab, wfProperties, setWfProperties, saveCurrentFlow,
  leaveConfirmOpen, setLeaveConfirmOpen, showLeaveDiff, setShowLeaveDiff, pendingLeaveActionRef,
  saveConfirmOpen, setSaveConfirmOpen, showSaveDiff, setShowSaveDiff, getUnsavedChangesList,
}: {
  nodes: WorkflowNode[];
  flowVariables: any[];
  selectedFlow: FlowData | null;
  setSelectedFlow: React.Dispatch<React.SetStateAction<FlowData | null>>;
  newFlowName: string;
  setNewFlowName: React.Dispatch<React.SetStateAction<string>>;
  edgeConfigDialogOpen: boolean;
  setEdgeConfigDialogOpen: (v: boolean) => void;
  editingEdge: any;
  setEditingEdge: React.Dispatch<React.SetStateAction<any>>;
  saveEdgeConfig: () => void;
  wfPropsOpen: boolean;
  setWfPropsOpen: (v: boolean) => void;
  wfPropsTab: 'logging' | 'general';
  setWfPropsTab: (t: 'logging' | 'general') => void;
  wfProperties: any;
  setWfProperties: React.Dispatch<React.SetStateAction<any>>;
  saveCurrentFlow: (skipOverwritePrompt?: boolean) => Promise<boolean>;
  leaveConfirmOpen: boolean;
  setLeaveConfirmOpen: (v: boolean) => void;
  showLeaveDiff: boolean;
  setShowLeaveDiff: React.Dispatch<React.SetStateAction<boolean>>;
  pendingLeaveActionRef: React.MutableRefObject<(() => void) | null>;
  saveConfirmOpen: boolean;
  setSaveConfirmOpen: (v: boolean) => void;
  showSaveDiff: boolean;
  setShowSaveDiff: React.Dispatch<React.SetStateAction<boolean>>;
  getUnsavedChangesList: () => string[];
}) {
  return (
    <>
      {/* Edge Condition Config Dialog */}
      <Dialog 
        open={edgeConfigDialogOpen} 
        onClose={() => { setEdgeConfigDialogOpen(false); setEditingEdge(null); }}
        maxWidth="sm"
        fullWidth
        PaperProps={{
          sx: {
            bgcolor: '#1a1a2e', color: '#e0e0e0',
            border: '1px solid #3d3d54', borderRadius: 2,
          }
        }}
      >
        <Box sx={{ p: 3 }}>
          <Typography sx={{ fontSize: 18, fontWeight: 600, mb: 3, display: 'flex', alignItems: 'center', gap: 1 }}>
            🔗 Transition condition
          </Typography>
          
          {editingEdge && (
            <>
              <Typography sx={{ fontSize: 12, color: '#707090', mb: 2 }}>
                Connection from: {nodes.find(n => n.id === editingEdge.source)?.config?.template_name || editingEdge.source} 
                → to: {nodes.find(n => n.id === editingEdge.target)?.config?.template_name || editingEdge.target}
              </Typography>

              <FormControl fullWidth sx={{ mb: 2 }}>
                <Typography sx={{ fontSize: 12, color: '#a0a0c0', mb: 0.5 }}>Condition type</Typography>
                <Select
                  value={editingEdge.conditionType || 'always'}
                  onChange={(e) => setEditingEdge({ ...editingEdge, conditionType: e.target.value as any })}
                  sx={{
                    bgcolor: '#252538', color: '#e0e0e0',
                    '& .MuiOutlinedInput-notchedOutline': { borderColor: '#3d3d54' },
                    '& .MuiSelect-icon': { color: '#707090' },
                  }}
                  MenuProps={{
                    PaperProps: { sx: { bgcolor: '#1a1a2e', border: '1px solid #3d3d54' } }
                  }}
                >
                  <MenuItem value="always" sx={{ color: '#e0e0e0' }}>Always (no condition)</MenuItem>
                  <MenuItem value="if_true" sx={{ color: '#e0e0e0' }}>If TRUE</MenuItem>
                  <MenuItem value="if_false" sx={{ color: '#e0e0e0' }}>If FALSE</MenuItem>
                  <MenuItem value="equals" sx={{ color: '#e0e0e0' }}>equals...</MenuItem>
                  <MenuItem value="not_equals" sx={{ color: '#e0e0e0' }}>not equal to...</MenuItem>
                  <MenuItem value="greater" sx={{ color: '#e0e0e0' }}>greater than...</MenuItem>
                  <MenuItem value="less" sx={{ color: '#e0e0e0' }}>less than...</MenuItem>
                  <MenuItem value="contains" sx={{ color: '#e0e0e0' }}>contains...</MenuItem>
                </Select>
              </FormControl>

              {editingEdge.conditionType && editingEdge.conditionType !== 'always' && (
                <>
                  <FormControl fullWidth sx={{ mb: 2 }}>
                    <Typography sx={{ fontSize: 12, color: '#a0a0c0', mb: 0.5 }}>Variable to check</Typography>
                    <Select
                      value={editingEdge.conditionVariable || ''}
                      onChange={(e) => setEditingEdge({ ...editingEdge, conditionVariable: e.target.value })}
                      sx={{
                        bgcolor: '#252538', color: '#e0e0e0',
                        '& .MuiOutlinedInput-notchedOutline': { borderColor: '#3d3d54' },
                        '& .MuiSelect-icon': { color: '#707090' },
                      }}
                      MenuProps={{
                        PaperProps: { sx: { bgcolor: '#1a1a2e', border: '1px solid #3d3d54' } }
                      }}
                    >
                      <MenuItem value="" sx={{ color: '#707090' }}>Select variable...</MenuItem>
                      {flowVariables.map(v => (
                        <MenuItem key={v.name} value={v.name} sx={{ color: '#e0e0e0' }}>
                          {v.name} ({v.type})
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>

                  {['equals', 'not_equals', 'greater', 'less', 'contains'].includes(editingEdge.conditionType) && (
                    <TextField
                      fullWidth
                      placeholder="Value to compare"
                      value={editingEdge.conditionValue || ''}
                      onChange={(e) => setEditingEdge({ ...editingEdge, conditionValue: e.target.value })}
                      sx={{
                        mb: 2,
                        '& .MuiOutlinedInput-root': {
                          bgcolor: '#252538', color: '#e0e0e0',
                          '& fieldset': { borderColor: '#3d3d54' },
                        },
                        '& .MuiOutlinedInput-input': { color: '#e0e0e0' },
                      }}
                    />
                  )}
                </>
              )}

              <TextField
                fullWidth
                placeholder="Label (optional)"
                value={editingEdge.label || ''}
                onChange={(e) => setEditingEdge({ ...editingEdge, label: e.target.value })}
                sx={{
                  mb: 3,
                  '& .MuiOutlinedInput-root': {
                    bgcolor: '#252538', color: '#e0e0e0',
                    '& fieldset': { borderColor: '#3d3d54' },
                  },
                  '& .MuiOutlinedInput-input': { color: '#e0e0e0' },
                }}
              />

              <Box sx={{ display: 'flex', gap: 2, justifyContent: 'flex-end' }}>
                <Button 
                  variant="outlined" 
                  onClick={() => { setEdgeConfigDialogOpen(false); setEditingEdge(null); }}
                  sx={{ color: '#a0a0c0', borderColor: '#3d3d54' }}
                >
                  Cancel
                </Button>
                <Button 
                  variant="contained" 
                  onClick={saveEdgeConfig}
                  sx={{ bgcolor: '#22c55e', '&:hover': { bgcolor: '#16a34a' } }}
                >
                  Save
                </Button>
              </Box>
            </>
          )}
        </Box>
      </Dialog>

      <Dialog open={wfPropsOpen} onClose={() => setWfPropsOpen(false)} maxWidth="md" fullWidth PaperProps={{ sx: { bgcolor: '#1e1e2f', color: '#f1f5f9', border: '1px solid #3d3d54' } }}>
        <DialogTitle sx={{ fontWeight: 700, borderBottom: '1px solid #2d2d44', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>Workflow Properties {selectedFlow ? `- ${selectedFlow.flow_name}` : ''}</span>
          <IconButton size="small" onClick={() => setWfPropsOpen(false)} sx={{ color: '#94a3b8' }}><Close /></IconButton>
        </DialogTitle>
        <DialogContent sx={{ p: 0, display: 'flex', minHeight: 320 }}>
          <Box sx={{ width: 195, borderRight: '1px solid #2d2d44', p: 1.5, display: 'flex', flexDirection: 'column', gap: 0.5, bgcolor: '#171726' }}>
            <Button fullWidth onClick={() => setWfPropsTab('general')} sx={{ justifyContent: 'flex-start', textTransform: 'none', color: wfPropsTab === 'general' ? '#fff' : '#94a3b8', bgcolor: wfPropsTab === 'general' ? 'rgba(99,102,241,0.22)' : 'transparent', fontWeight: 600 }}>General</Button>
            <Button fullWidth onClick={() => setWfPropsTab('logging')} sx={{ justifyContent: 'flex-start', textTransform: 'none', color: wfPropsTab === 'logging' ? '#fff' : '#94a3b8', bgcolor: wfPropsTab === 'logging' ? 'rgba(99,102,241,0.22)' : 'transparent', fontWeight: 600 }}>Execution Logs & Level</Button>
          </Box>
          <Box sx={{ flex: 1, p: 3, display: 'flex', flexDirection: 'column', gap: 2 }}>
            {wfPropsTab === 'logging' ? (
              <>
                <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>Execution Log Storage</Typography>
                <FormControl fullWidth size="small">
                  <Select value={wfProperties.logging.storage_target} onChange={(e) => setWfProperties(prev => ({ ...prev, logging: { ...prev.logging, storage_target: e.target.value as any } }))} sx={{ color: '#f1f5f9', bgcolor: '#252538' }}>
                    <MenuItem value="database">PostgreSQL Execution History (Database)</MenuItem>
                    <MenuItem value="file">Local JSONL File on Server</MenuItem>
                    <MenuItem value="both">Both Database & Local File</MenuItem>
                    <MenuItem value="none">Do Not Persist Logs (Memory Only)</MenuItem>
                  </Select>
                </FormControl>
                {(wfProperties.logging.storage_target === 'file' || wfProperties.logging.storage_target === 'both') && (
                  <TextField label="Log File Path" size="small" fullWidth value={wfProperties.logging.file_path} onChange={(e) => setWfProperties(prev => ({ ...prev, logging: { ...prev.logging, file_path: e.target.value } }))} InputProps={{ sx: { color: '#f1f5f9', bgcolor: '#252538' } }} InputLabelProps={{ sx: { color: '#94a3b8' } }} />
                )}
                <Divider sx={{ borderColor: '#2d2d44' }} />
                <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>Component Log Level Policy</Typography>
                <FormControl fullWidth size="small">
                  <Select value={wfProperties.logging.override_mode} onChange={(e) => setWfProperties(prev => ({ ...prev, logging: { ...prev.logging, override_mode: e.target.value as any } }))} sx={{ color: '#f1f5f9', bgcolor: '#252538' }}>
                    <MenuItem value="component">Use Component-Level Settings (No Override)</MenuItem>
                    <MenuItem value="override">Override All Components in This Workflow</MenuItem>
                  </Select>
                </FormControl>
                {wfProperties.logging.override_mode === 'override' && (
                  <FormControl fullWidth size="small">
                    <InputLabel sx={{ color: '#94a3b8' }}>Workflow Override Log Level</InputLabel>
                    <Select label="Workflow Override Log Level" value={wfProperties.logging.level} onChange={(e) => setWfProperties(prev => ({ ...prev, logging: { ...prev.logging, level: e.target.value as any } }))} sx={{ color: '#f1f5f9', bgcolor: '#252538' }}>
                      <MenuItem value="off">Off (Disable Component Logging)</MenuItem>
                      <MenuItem value="error">Errors Only</MenuItem>
                      <MenuItem value="normal">Normal (Standard Summary)</MenuItem>
                      <MenuItem value="verbose">Verbose (Full Payload Diagnostics)</MenuItem>
                    </Select>
                  </FormControl>
                )}
              </>
            ) : (
              <>
                <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>Workflow Name</Typography>
                <TextField
                  size="small"
                  fullWidth
                  placeholder="Enter workflow name..."
                  value={selectedFlow ? selectedFlow.flow_name : newFlowName}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (selectedFlow) {
                      setSelectedFlow(prev => prev ? { ...prev, flow_name: val } : null);
                    } else {
                      setNewFlowName(val);
                    }
                  }}
                  InputProps={{ sx: { color: '#f1f5f9', bgcolor: '#252538' } }}
                />
                <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>Description</Typography>
                <TextField
                  size="small"
                  fullWidth
                  multiline
                  minRows={2}
                  placeholder="Optional workflow description..."
                  value={selectedFlow?.description || ''}
                  disabled={!selectedFlow}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedFlow(prev => prev ? { ...prev, description: val } : null);
                  }}
                  InputProps={{ sx: { color: '#f1f5f9', bgcolor: '#252538' } }}
                />
              </>
            )}
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 1.5, borderTop: '1px solid #2d2d44' }}>
          <Button onClick={() => setWfPropsOpen(false)} sx={{ color: '#94a3b8' }}>Close</Button>
          <Button variant="contained" onClick={async () => { setWfPropsOpen(false); if (selectedFlow) { await saveCurrentFlow(); } else { showToast('Properties applied - click Save after naming the workflow', 'info'); } }} sx={{ bgcolor: '#6366f1' }}>Apply & Save</Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={leaveConfirmOpen}
        onClose={() => { setLeaveConfirmOpen(false); setShowLeaveDiff(false); pendingLeaveActionRef.current = null; }}
        maxWidth={showLeaveDiff ? 'sm' : 'xs'}
        fullWidth
        PaperProps={{ sx: { bgcolor: '#1e1e2f', color: '#e2e8f0', border: '1px solid #2d2d44', borderRadius: 2 } }}
      >
        <DialogTitle sx={{ fontSize: '1rem', fontWeight: 600, borderBottom: '1px solid #2d2d44', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span>Unsaved Changes</span>
          <Button
            size="small"
            onClick={() => setShowLeaveDiff((v) => !v)}
            sx={{ textTransform: 'none', fontSize: 12, color: '#a5b4fc', bgcolor: 'rgba(99,102,241,0.14)', px: 1.25, '&:hover': { bgcolor: 'rgba(99,102,241,0.25)' } }}
          >
            {showLeaveDiff ? 'Hide Changes' : 'Show Changes'}
          </Button>
        </DialogTitle>
        <DialogContent sx={{ pt: 2.5 }}>
          <Typography variant="body2" sx={{ color: '#cbd5e1', lineHeight: 1.6 }}>
            Do you want to save your changes to this flow before leaving?
          </Typography>
          {showLeaveDiff && (
            <Box sx={{ mt: 2, p: 1.5, bgcolor: '#131322', border: '1px solid #2d2d44', borderRadius: 1.5, maxHeight: 220, overflowY: 'auto' }}>
              <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', mb: 1, textTransform: 'uppercase' }}>
                Changes Since Last Save
              </Typography>
              {getUnsavedChangesList().map((line, idx) => (
                <Typography
                  key={idx}
                  sx={{
                    fontSize: 12,
                    fontFamily: 'monospace',
                    py: 0.35,
                    color: line.startsWith('+') ? '#4ade80' : line.startsWith('-') ? '#f87171' : '#fbbf24',
                  }}
                >
                  {line}
                </Typography>
              ))}
            </Box>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 1.5, borderTop: '1px solid #2d2d44', gap: 1 }}>
          <Button onClick={() => { setLeaveConfirmOpen(false); setShowLeaveDiff(false); pendingLeaveActionRef.current = null; }} sx={{ color: '#94a3b8' }}>
            Cancel
          </Button>
          <Button
            onClick={() => { const act = pendingLeaveActionRef.current; setLeaveConfirmOpen(false); setShowLeaveDiff(false); pendingLeaveActionRef.current = null; if (act) act(); }}
            sx={{ color: '#f87171', '&:hover': { bgcolor: 'rgba(248,113,113,0.1)' } }}
          >
            Don't Save
          </Button>
          <Button
            variant="contained"
            onClick={async () => {
              const ok = await saveCurrentFlow(true);
              const act = pendingLeaveActionRef.current;
              setLeaveConfirmOpen(false);
              setShowLeaveDiff(false);
              pendingLeaveActionRef.current = null;
              if (ok && act) act();
            }}
            sx={{ bgcolor: '#22c55e', '&:hover': { bgcolor: '#16a34a' } }}
          >
            Save
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={saveConfirmOpen}
        onClose={() => { setSaveConfirmOpen(false); setShowSaveDiff(false); }}
        maxWidth={showSaveDiff ? 'sm' : 'xs'}
        fullWidth
        PaperProps={{ sx: { bgcolor: '#1e1e2f', color: '#e2e8f0', border: '1px solid #2d2d44', borderRadius: 2 } }}
      >
        <DialogTitle sx={{ fontSize: '1rem', fontWeight: 600, borderBottom: '1px solid #2d2d44', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span>Save Changes</span>
          <Button
            size="small"
            onClick={() => setShowSaveDiff((v) => !v)}
            sx={{ textTransform: 'none', fontSize: 12, color: '#a5b4fc', bgcolor: 'rgba(99,102,241,0.14)', px: 1.25, '&:hover': { bgcolor: 'rgba(99,102,241,0.25)' } }}
          >
            {showSaveDiff ? 'Hide Changes' : 'Show Changes'}
          </Button>
        </DialogTitle>
        <DialogContent sx={{ pt: 2.5 }}>
          <Typography variant="body2" sx={{ color: '#cbd5e1', lineHeight: 1.6 }}>
            Overwrite existing flow "{selectedFlow?.flow_name || newFlowName}" with your new changes?
          </Typography>
          {showSaveDiff && (
            <Box sx={{ mt: 2, p: 1.5, bgcolor: '#131322', border: '1px solid #2d2d44', borderRadius: 1.5, maxHeight: 220, overflowY: 'auto' }}>
              <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', mb: 1, textTransform: 'uppercase' }}>
                Changes Since Last Save
              </Typography>
              {getUnsavedChangesList().map((line, idx) => (
                <Typography
                  key={idx}
                  sx={{
                    fontSize: 12,
                    fontFamily: 'monospace',
                    py: 0.35,
                    color: line.startsWith('+') ? '#4ade80' : line.startsWith('-') ? '#f87171' : '#fbbf24',
                  }}
                >
                  {line}
                </Typography>
              ))}
            </Box>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 1.5, borderTop: '1px solid #2d2d44', gap: 1 }}>
          <Button onClick={() => { setSaveConfirmOpen(false); setShowSaveDiff(false); }} sx={{ color: '#94a3b8' }}>
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={async () => {
              setSaveConfirmOpen(false);
              setShowSaveDiff(false);
              await saveCurrentFlow(true);
            }}
            sx={{ bgcolor: '#22c55e', '&:hover': { bgcolor: '#16a34a' } }}
          >
            Confirm & Save
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
