import React from 'react';
import { Box, Typography, TextField, FormControl, Select, MenuItem, Chip } from '@mui/material';
import type { FlowVariable, WorkflowNode } from '../dialogs/ApiRequestDialog';

interface FileTargetOutputFieldProps {
  config: Record<string, any>;
  setConfig: React.Dispatch<React.SetStateAction<Record<string, any>>>;
  upstreamNode: WorkflowNode | null;
  inputNode: WorkflowNode | null;
  schemaPreview: { columns: { name: string; sample: string }[] } | null;
  flowVariables: FlowVariable[];
  inputSx: any;
}

export function FileTargetOutputField({
  config, setConfig, upstreamNode, inputNode, schemaPreview, flowVariables, inputSx,
}: FileTargetOutputFieldProps) {
                  const isSplitMode = Boolean(config.split_by);
                  const fSet = new Set<string>();
                  const addKeys = (s: any) => { const first = Array.isArray(s) ? s.at(0) : s?.records?.at?.(0) ?? s; if (first && typeof first === 'object') Object.keys(first).forEach(k => fSet.add(k)); };
                  [upstreamNode, inputNode].filter(Boolean).forEach((srcNode: any) => {
                    const ic = srcNode.config || {};
                    (ic.output_fields || []).forEach((f: any) => { const n = typeof f === 'string' ? f : f?.name || f?.field; if (n) fSet.add(String(n)); });
                    (ic.output_mappings || []).forEach((m: any) => { const c = m?.output || m?.target || m?.to || m?.field; if (c) fSet.add(String(c)); });
                    (ic.mappings || []).forEach((m: any) => { const c = m?.target || m?.output || m?.to || m?.field; if (c) fSet.add(String(c)); });
                    (ic.selected_fields || []).forEach((f: any) => f && fSet.add(String(f)));
                    (ic.parsed_fields || []).forEach((f: any) => { const n = typeof f === 'string' ? f : f?.name; if (n) fSet.add(String(n)); });
                    (ic.transform_blocks || []).forEach((b: any) => { if (b?.config?.target_field) fSet.add(String(b.config.target_field)); if (b?.config?.field) fSet.add(String(b.config.field)); });
                    (ic.external_api_fields || []).forEach((f: any) => f && fSet.add(String(f)));
                    if (ic.external_api_sample) addKeys(ic.external_api_sample);
                    (ic.external_output_mappings || []).forEach((m: any) => m?.field && fSet.add(String(m.field)));
                    if (srcNode.type === 'loop') { if (ic.loop_variable) fSet.add(String(ic.loop_variable)); if (ic.index_variable) fSet.add(String(ic.index_variable)); }
                  });
                  (schemaPreview?.columns || []).forEach(c => c?.name && fSet.add(c.name));
                  const fList = Array.from(fSet);
                  const srcLabel = upstreamNode?.config?.template_name || upstreamNode?.type || inputNode?.type || 'upstream';
                  return (
                    <Box sx={{ p: 1.5, bgcolor: '#171728', border: '1px solid #2e2e4a', borderRadius: 1.5 }}>
                      <Typography sx={{ fontSize: 11, color: '#94a3b8', fontWeight: 600, mb: 1 }}>File Output Mode (Choose One):</Typography>
                      <Box sx={{ display: 'flex', bgcolor: '#10101e', borderRadius: 1.5, p: 0.4, mb: 1.5, border: '1px solid #2e2e4a' }}>
                        <Box
                          onClick={() => setConfig({ ...config, split_by: '', filename: config.filename || 'output.jsonl' })}
                          sx={{
                            flex: 1, textAlign: 'center', py: 0.65, px: 1, borderRadius: 1, cursor: 'pointer',
                            background: !isSplitMode ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : 'transparent',
                          }}
                        >
                          <Typography sx={{ fontSize: 11.5, fontWeight: !isSplitMode ? 600 : 400, color: !isSplitMode ? '#fff' : '#8080a0' }}>
                            Single File (Output Filename)
                          </Typography>
                        </Box>
                        <Box
                          onClick={() => setConfig({ ...config, filename: '', split_by: config.split_by || fList[0] || '__split__' })}
                          sx={{
                            flex: 1, textAlign: 'center', py: 0.65, px: 1, borderRadius: 1, cursor: 'pointer',
                            background: isSplitMode ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : 'transparent',
                          }}
                        >
                          <Typography sx={{ fontSize: 11.5, fontWeight: isSplitMode ? 600 : 400, color: isSplitMode ? '#fff' : '#8080a0' }}>
                            Split Into Separate Files By Field
                          </Typography>
                        </Box>
                      </Box>

                      {!isSplitMode ? (
                        <Box>
                          <TextField fullWidth size="small" autoComplete="off" value={config.filename ?? 'output.jsonl'} onChange={(e) => setConfig({ ...config, filename: e.target.value, split_by: '' })} placeholder="output.jsonl" sx={inputSx} />
                          <Box sx={{ mt: 1, p: 1, bgcolor: '#121222', border: '1px solid #282842', borderRadius: 1 }}>
                            <Typography sx={{ fontSize: 10.5, color: '#a5b4fc', fontWeight: 600, mb: 0.6 }}>Insert Defined Flow Variable into Filename:</Typography>
                            {(flowVariables || []).length > 0 ? (
                              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                                {(flowVariables || []).map((v) => (
                                  <Chip key={v.name} label={`{{${v.name}}}`} size="small" onClick={() => { const cur = String(config.filename ?? 'output.jsonl'); const dot = cur.lastIndexOf('.'); setConfig({ ...config, split_by: '', filename: dot > 0 ? `${cur.slice(0, dot)}_{{${v.name}}}${cur.slice(dot)}` : `${cur}_{{${v.name}}}` }); }} sx={{ bgcolor: '#252545', color: '#c4b5fd', border: '1px solid rgba(139, 92, 246, 0.4)', fontFamily: 'monospace', fontSize: 11, cursor: 'pointer', '&:hover': { bgcolor: '#7c4dff', color: '#fff' } }} />
                                ))}
                              </Box>
                            ) : <Typography sx={{ fontSize: 11, color: '#8080a0' }}>No Flow Variables defined yet. Add variables in the Variables tab first.</Typography>}
                          </Box>
                        </Box>
                      ) : (
                        <Box>
                          <FormControl fullWidth size="small">
                            <Select value={config.split_by === '__split__' ? '' : (config.split_by ?? '')} displayEmpty onChange={(e) => setConfig({ ...config, split_by: e.target.value, filename: '' })} sx={inputSx} MenuProps={{ sx: { zIndex: 2000 }, PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#e0e0e0' } } } }}>
                              <MenuItem value=""><em style={{ color: '#9090b0' }}>-- Select input field to name each file --</em></MenuItem>
                              {fList.map(fn => <MenuItem key={fn} value={fn}>{fn}</MenuItem>)}
                              {config.split_by && config.split_by !== '__split__' && !fList.includes(config.split_by) && <MenuItem value={config.split_by}>{config.split_by}</MenuItem>}
                            </Select>
                          </FormControl>
                          <Typography sx={{ fontSize: 11, color: '#7070a0', mt: 0.5 }}>{fList.length ? `Detected ${fList.length} field(s) from connected ${srcLabel} node` : `Connected node (${srcLabel}) has no detected schema fields yet.`}</Typography>
                        </Box>
                      )}
                    </Box>
                  );
}
