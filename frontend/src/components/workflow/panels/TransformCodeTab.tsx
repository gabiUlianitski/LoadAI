import React from 'react';
import {
  Box, Typography, TextField, Button, IconButton, Select, MenuItem,
  FormControl, Chip, Tooltip, InputLabel,
} from '@mui/material';
import { Delete, ViewModule, Code, ChevronRight, Functions, Input, Output, DataObject } from '@mui/icons-material';
import jsFunctionsConfig from '../../../config/jsFunctionsConfig.json';
import type { FlowVariable } from '../dialogs/TransformDataDialog';
import type { ParsedField } from './TransformTreeViews';

export interface TransformBlock {
  id: string;
  type: 'condition' | 'set_value' | 'transform' | 'loop';
  config: Record<string, any>;
}

interface TransformCodeTabProps {
  config: Record<string, any>;
  setConfig: React.Dispatch<React.SetStateAction<Record<string, any>>>;
  expandedNodes: Record<string, boolean>;
  setExpandedNodes: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  flowVariables: FlowVariable[];
  globalVariables: FlowVariable[];
  parseCodeToBlocks: (codeStr: string, existing?: TransformBlock[]) => TransformBlock[];
  blocksToCode: (blocks: TransformBlock[], indent?: string) => string;
  syncFromBlocks: (blocks: TransformBlock[], prevConfig: Record<string, any>) => Record<string, any>;
  addBlock: (type: TransformBlock['type']) => void;
  inputSx: any;
}

export function TransformCodeTab({
  config, setConfig, expandedNodes, setExpandedNodes, flowVariables, globalVariables,
  parseCodeToBlocks, blocksToCode, syncFromBlocks, addBlock, inputSx,
}: TransformCodeTabProps) {
  return (
          <Box>
            {/* Mode Selection */}
            <Box sx={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 1.5, mb: 2 }}>
              <Box sx={{ display: 'flex', gap: 0.5 }}>
                {[{ value: 'blocks', label: 'Blocks', icon: <ViewModule sx={{ fontSize: 12 }} /> }, { value: 'code', label: 'Code', icon: <Code sx={{ fontSize: 12 }} /> }].map(opt => (
                  <Box key={opt.value} onClick={() => {
                    if (opt.value === 'blocks') {
                      const parsed = parseCodeToBlocks(config.transformation_code, config.transformation_blocks);
                      setConfig({ ...config, transformation_mode: 'blocks', ...syncFromBlocks(parsed, config) });
                    } else {
                      setConfig({ ...config, transformation_mode: opt.value, transformation_code: blocksToCode(config.transformation_blocks) || config.transformation_code });
                    }
                  }}
                    sx={{
                      px: 1.5, py: 0.4, borderRadius: 1, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 0.5,
                      bgcolor: config.transformation_mode === opt.value ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : '#252540',
                      background: config.transformation_mode === opt.value ? 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' : '#252540',
                      border: '1px solid', borderColor: config.transformation_mode === opt.value ? '#8b5cf6' : '#3a3a5a',
                    }}>
                    <Box sx={{ color: config.transformation_mode === opt.value ? '#fff' : '#cbd5e1', display: 'flex', alignItems: 'center' }}>{opt.icon}</Box>
                    <Typography sx={{ fontSize: 13.5, fontWeight: config.transformation_mode === opt.value ? 600 : 400, color: config.transformation_mode === opt.value ? '#fff' : '#e2e8f0' }}>{opt.label}</Typography>
                  </Box>
                ))}
              </Box>
              <Typography sx={{ fontSize: 13.5, color: '#cbd5e1' }}>Transformation Mode</Typography>
            </Box>

            {config.transformation_mode === 'blocks' ? (
              <Box>
                {config.selected_fields?.length > 0 && (
                  <Box sx={{ mb: 2, p: 1.5, bgcolor: '#1a1a2e', borderRadius: 1, border: '1px solid #3a3a5a' }}>
                    <Typography sx={{ fontSize: 13.5, color: '#cbd5e1', mb: 1 }}>Selected fields ({config.selected_fields.length}):</Typography>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                      {config.selected_fields.map((fieldName: string, idx: number) => {
                        const field = config.parsed_fields.find((f: ParsedField) => f.name === fieldName);
                        return <Chip key={idx} label={fieldName} size="small" sx={{ bgcolor: field?.type === 'number' ? 'rgba(59, 130, 246, 0.2)' : field?.type === 'array' ? 'rgba(139, 92, 246, 0.2)' : '#3a3a5a', color: field?.type === 'number' ? '#3b82f6' : field?.type === 'array' ? '#8b5cf6' : '#f8fafc', fontSize: 11.5, height: 20 }} />;
                      })}
                    </Box>
                  </Box>
                )}

                <Typography sx={{ fontSize: 12.5, color: '#cbd5e1', mb: 1 }}>Add Block:</Typography>
                <Box sx={{ display: 'flex', gap: 1, mb: 2, flexWrap: 'wrap' }}>
                  {[{ type: 'condition', label: '🔀 Condition', color: '#f59e0b' }, { type: 'set_value', label: '✏️ Set Value', color: '#22c55e' }, { type: 'transform', label: '🔄 Transform', color: '#3b82f6' }, { type: 'loop', label: '🔁 Loop', color: '#8b5cf6' }].map(block => (
                    <Button key={block.type} size="small" onClick={() => addBlock(block.type as TransformBlock['type'])}
                      sx={{ bgcolor: block.color + '30', color: '#f8fafc', border: `1px solid ${block.color}99`, fontSize: 12.5, fontWeight: 600, px: 1.5, py: 0.55, '&:hover': { bgcolor: block.color + '48' } }}>
                      {block.label}
                    </Button>
                  ))}
                </Box>

                {config.transformation_blocks.length === 0 ? (
                  <Box sx={{ textAlign: 'center', py: 4, color: '#94a3b8' }}>
                    <Typography sx={{ fontSize: 32, mb: 1 }}>📦</Typography>
                    <Typography sx={{ fontSize: 12 }}>No blocks. Add a block above.</Typography>
                  </Box>
                ) : (
                  <>
                  {(() => {
                    const sx = { '& .MuiInputBase-root': { bgcolor: '#1a1a2e', fontFamily: "'Cascadia Code', 'Consolas', monospace", fontSize: 13.5, letterSpacing: '0.015em', color: '#f8fafc' }, '& .MuiInputLabel-root': { color: '#94a3b8', fontSize: 11 } };
                    const makeBlock = (type: TransformBlock['type']): TransformBlock => ({
                      id: `block-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                      type,
                      config: type === 'condition' ? { condition: 'vars.index >= 0', children: [] } : type === 'set_value' ? { target: 'OutIndex', expression: 'vars.index' } : { code: '' },
                    });
                    const getChildren = (b: TransformBlock): TransformBlock[] =>
                      Array.isArray(b.config?.children) ? b.config.children : (b.config?.then_code ? parseCodeToBlocks(b.config.then_code, []) : []);
                    const patchTree = (list: TransformBlock[], targetId: string, fn: (b: TransformBlock) => TransformBlock | null): TransformBlock[] =>
                      list.flatMap((b) => {
                        if (b.id === targetId) { const r = fn(b); return r ? [r] : []; }
                        if (b.type === 'condition') {
                          const nextKids = patchTree(getChildren(b), targetId, fn);
                          return [{ ...b, config: { ...(b.config || {}), children: nextKids, then_code: '' } }];
                        }
                        return [b];
                      });
                    const applyTree = (nextTree: TransformBlock[]) => setConfig({ ...config, ...syncFromBlocks(nextTree, config) });
                    const renderCard = (block: TransformBlock, depth = 0): React.ReactNode => {
                      const kids = block.type === 'condition' ? getChildren(block) : [];
                      const pickerOpen = !!expandedNodes[`add_${block.id}`];
                      return (
                        <Box key={block.id} sx={{ p: 1.5, borderRadius: 2, bgcolor: depth ? '#1e1e36' : '#252540', border: '1px solid #3a3a5a', borderLeft: depth ? '3px solid #f59e0b' : '1px solid #3a3a5a', display: 'flex', flexDirection: 'column', gap: 1 }}>
                          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <Typography sx={{ fontSize: 13.5, fontWeight: 600, color: '#f8fafc' }}>{block.type === 'condition' ? 'Condition (if)' : block.type === 'set_value' ? 'Set Value' : block.type === 'transform' ? 'Transform' : 'Loop'}</Typography>
                            <IconButton size="small" onClick={() => applyTree(patchTree(config.transformation_blocks, block.id, () => null))} sx={{ color: '#ef4444' }}><Delete fontSize="small" /></IconButton>
                          </Box>
                          {block.type === 'condition' && (
                            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                              <TextField fullWidth size="small" label="Condition" value={block.config?.condition ?? ''} onChange={(e) => applyTree(patchTree(config.transformation_blocks, block.id, (b) => ({ ...b, config: { ...(b.config || {}), condition: e.target.value } })))} sx={sx} />
                              {kids.length > 0 && <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, pl: 1 }}>{kids.map((k) => renderCard(k, depth + 1))}</Box>}
                              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                                <Button size="small" onClick={() => setExpandedNodes((prev) => ({ ...prev, [`add_${block.id}`]: !prev[`add_${block.id}`] }))} sx={{ minWidth: 28, px: 1, fontSize: 13.5, fontWeight: 700, color: '#f59e0b', bgcolor: 'rgba(245,158,11,0.14)', border: '1px solid rgba(245,158,11,0.4)' }}>+</Button>
                                {pickerOpen && ([{ type: 'condition', label: 'Condition', color: '#f59e0b' }, { type: 'set_value', label: 'Set Value', color: '#22c55e' }, { type: 'transform', label: 'Transform', color: '#3b82f6' }, { type: 'loop', label: 'Loop', color: '#8b5cf6' }] as const).map((opt) => (
                                  <Button key={opt.type} size="small" onClick={() => {
                                    applyTree(patchTree(config.transformation_blocks, block.id, (b) => ({ ...b, config: { ...(b.config || {}), children: [...getChildren(b), makeBlock(opt.type)], then_code: '' } })));
                                    setExpandedNodes((prev) => ({ ...prev, [`add_${block.id}`]: false }));
                                  }} sx={{ fontSize: 13.5, py: 0.25, color: opt.color, bgcolor: opt.color + '20', border: `1px solid ${opt.color}50` }}>{opt.label}</Button>
                                ))}
                              </Box>
                            </Box>
                          )}
                          {block.type === 'set_value' && (
                            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 1 }}>
                              <TextField size="small" label="Target Field" value={block.config?.target ?? ''} onChange={(e) => applyTree(patchTree(config.transformation_blocks, block.id, (b) => ({ ...b, config: { ...(b.config || {}), target: e.target.value } })))} sx={sx} />
                              <TextField size="small" label="Value / Expression" value={block.config?.expression ?? (block.config?.source ? `input.${block.config.source}` : '')} onChange={(e) => applyTree(patchTree(config.transformation_blocks, block.id, (b) => ({ ...b, config: { ...(b.config || {}), expression: e.target.value, source: '' } })))} sx={sx} />
                            </Box>
                          )}
                          {block.type === 'transform' && (() => {
                            const targetVal = block.config?.target ?? '';
                            const exprVal = block.config?.expression ?? block.config?.code ?? '';
                            const outOpts = Array.from(new Set([
                              ...(config.output_fields || []).map((f: any) => f.name).filter(Boolean),
                              ...(config.output_mappings || []).map((m: any) => m.target).filter(Boolean),
                              ...(targetVal ? [targetVal] : []),
                            ]));
                            const inFields = (config.selected_fields?.length ? config.selected_fields : (config.parsed_fields || []).map((f: ParsedField) => f.name));
                            const srcOpts = [
                              ...(flowVariables || []).map((v: FlowVariable) => ({ value: `vars.${v.name}`, label: `vars.${v.name} (workflow)` })),
                              ...(globalVariables || []).map((v: FlowVariable) => ({ value: `global.${v.name}`, label: `global.${v.name} (global)` })),
                              ...inFields.map((fn: string) => ({ value: `input.${fn}`, label: `input.${fn} (input)` })),
                              ...(exprVal && !['vars.', 'global.', 'input.'].some(px => exprVal.startsWith(px)) ? [{ value: exprVal, label: exprVal }] : []),
                            ];
                            const setFields = (patch: Record<string, any>) => applyTree(patchTree(config.transformation_blocks, block.id, (b) => ({ ...b, config: { ...(b.config || {}), ...patch, code: '' } })));
                            return (
                              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 1 }}>
                                <FormControl fullWidth size="small" sx={sx}>
                                  <InputLabel>Output Field</InputLabel>
                                  <Select label="Output Field" value={targetVal} onChange={(e) => setFields({ target: String(e.target.value) })} MenuProps={{ PaperProps: { sx: { bgcolor: '#1e1e36', color: '#f8fafc' } } }}>
                                    {outOpts.length === 0 && <MenuItem value="" disabled>No output fields defined</MenuItem>}
                                    {outOpts.map((o) => <MenuItem key={o} value={o} sx={{ fontFamily: 'monospace', fontSize: 13 }}>output.{o}</MenuItem>)}
                                  </Select>
                                </FormControl>
                                <FormControl fullWidth size="small" sx={sx}>
                                  <InputLabel>Input Field / Variable</InputLabel>
                                  <Select label="Input Field / Variable" value={exprVal} onChange={(e) => setFields({ expression: String(e.target.value) })} MenuProps={{ PaperProps: { sx: { bgcolor: '#1e1e36', color: '#f8fafc' } } }}>
                                    {srcOpts.length === 0 && <MenuItem value="" disabled>No inputs or variables</MenuItem>}
                                    {srcOpts.map((opt) => <MenuItem key={opt.value} value={opt.value} sx={{ fontFamily: 'monospace', fontSize: 13 }}>{opt.label}</MenuItem>)}
                                  </Select>
                                </FormControl>
                              </Box>
                            );
                          })()}
                          {block.type === 'loop' && (
                            <TextField fullWidth size="small" multiline minRows={2} label="Statement" value={block.config?.code ?? ''} onChange={(e) => applyTree(patchTree(config.transformation_blocks, block.id, (b) => ({ ...b, config: { ...(b.config || {}), code: e.target.value } })))} sx={sx} />
                          )}
                        </Box>
                      );
                    };
                    return <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>{config.transformation_blocks.map((b: TransformBlock) => renderCard(b, 0))}</Box>;
                  })()}
                  </>
                )}
              </Box>
            ) : (
              <Box>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Typography sx={{ fontSize: 13, color: '#cbd5e1', fontWeight: 500 }}>Language:</Typography>
                    <FormControl size="small" sx={{ minWidth: 150 }}>
                      <Select
                        value={config.code_language || 'javascript'}
                        onChange={(e) => setConfig({ ...config, code_language: String(e.target.value) })}
                        sx={{ ...inputSx, '& .MuiSelect-select': { py: 0.45, px: 1.25, fontSize: 13, fontWeight: 600 } }}
                        MenuProps={{ PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#f8fafc', fontSize: 13 } } } }}
                      >
                        <MenuItem value="javascript">JavaScript</MenuItem>
                        <MenuItem value="python">Python</MenuItem>
                      </Select>
                    </FormControl>
                  </Box>
                  <Typography sx={{ fontSize: 13.5, color: '#f8fafc', fontWeight: 500 }}>
                    Transformation Code ({(config.code_language || 'javascript') === 'python' ? 'Python' : 'JavaScript'})
                  </Typography>
                </Box>
                <Box sx={{ display: 'flex', gap: 2 }}>
                  {/* Sidebar */}
                  <Box sx={{ width: 225, bgcolor: '#1a1a2e', borderRadius: 1, border: '1px solid #3a3a5a', overflow: 'hidden', alignSelf: 'flex-start' }}>
                    {/* JS Functions */}
                    <Box>
                      <Box onClick={() => setExpandedNodes(prev => ({ ...prev, jsFunctions: !prev.jsFunctions }))}
                        sx={{ display: 'flex', alignItems: 'center', gap: 0.5, p: 0.75, cursor: 'pointer', bgcolor: '#252540', borderBottom: '1px solid #3a3a5a', '&:hover': { bgcolor: '#2a2a4a' } }}>
                        <ChevronRight sx={{ fontSize: 14, color: '#cbd5e1', transform: expandedNodes.jsFunctions ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }} />
                        <Functions sx={{ fontSize: 14, color: '#8b5cf6' }} />
                        <Typography sx={{ fontSize: 13.5, color: '#e2e8f0', fontWeight: 600 }}>{(config.code_language || 'javascript') === 'python' ? 'Helper Functions' : 'JS Functions'}</Typography>
                      </Box>
                      {expandedNodes.jsFunctions && (
                        <Box sx={{ maxHeight: 250, overflowY: 'auto', '&::-webkit-scrollbar': { width: 4 }, '&::-webkit-scrollbar-thumb': { background: '#4a4a6a', borderRadius: 2 } }}>
                          {jsFunctionsConfig.categories.map((cat) => (
                            <Box key={cat.key}>
                              <Box onClick={() => setExpandedNodes(prev => ({ ...prev, [`fn_${cat.key}`]: !prev[`fn_${cat.key}`] }))}
                                sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1, py: 0.55, cursor: 'pointer', borderBottom: '1px solid #2a2a4a', '&:hover': { bgcolor: '#2a2a4a' } }}>
                                <ChevronRight sx={{ fontSize: 13.5, color: cat.color, transform: expandedNodes[`fn_${cat.key}`] ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }} />
                                <Typography sx={{ fontSize: 11.5, color: cat.color, fontWeight: 600 }}>{cat.name}</Typography>
                                <Typography sx={{ fontSize: 13.5, color: '#94a3b8', ml: 'auto' }}>({cat.functions.length})</Typography>
                              </Box>
                              {expandedNodes[`fn_${cat.key}`] && (
                                <Box sx={{ bgcolor: '#1a1a2e' }}>
                                  {cat.functions.map((fn, idx) => (
                                    <Tooltip key={idx} title={<Box sx={{ whiteSpace: 'pre-line', p: 0.5 }}><Typography sx={{ fontSize: 12.5, fontWeight: 600, color: '#fff', mb: 0.5 }}>{fn.name}</Typography><Typography sx={{ fontSize: 13.5, color: '#f8fafc' }}>{fn.tip}</Typography></Box>} placement="left" arrow enterDelay={300}>
                                      <Box onDoubleClick={() => {
                                        const textarea = document.querySelector('textarea[placeholder*="input"]') as HTMLTextAreaElement;
                                        if (textarea) {
                                          const start = textarea.selectionStart;
                                          const end = textarea.selectionEnd;
                                          const text = config.transformation_code || '';
                                          setConfig({ ...config, transformation_code: text.substring(0, start) + fn.name + text.substring(end) });
                                        }
                                      }} sx={{ px: 1.5, py: 0.45, cursor: 'pointer', '&:hover': { bgcolor: '#3a3a5a' } }}>
                                        <Typography sx={{ fontSize: 13.5, color: '#c4b5fd', fontFamily: "'Cascadia Code', 'JetBrains Mono', 'Fira Code', 'Consolas', monospace", fontWeight: 500 }}>{fn.name}</Typography>
                                        <Typography sx={{ fontSize: 13.5, color: '#94a3b8' }}>{fn.desc}</Typography>
                                      </Box>
                                    </Tooltip>
                                  ))}
                                </Box>
                              )}
                            </Box>
                          ))}
                        </Box>
                      )}
                    </Box>

                    {/* Input Fields */}
                    <Box>
                      <Box onClick={() => setExpandedNodes(prev => ({ ...prev, inputFields: !prev.inputFields }))}
                        sx={{ display: 'flex', alignItems: 'center', gap: 0.5, p: 0.75, cursor: 'pointer', bgcolor: '#252540', borderBottom: '1px solid #3a3a5a', '&:hover': { bgcolor: '#2a2a4a' } }}>
                        <ChevronRight sx={{ fontSize: 14, color: '#cbd5e1', transform: expandedNodes.inputFields ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }} />
                        <Input sx={{ fontSize: 14, color: '#22c55e' }} />
                        <Typography sx={{ fontSize: 13.5, color: '#e2e8f0', fontWeight: 600 }}>Input Fields</Typography>
                      </Box>
                      {expandedNodes.inputFields && (
                        <Box sx={{ p: 0.5, maxHeight: 120, overflowY: 'auto', '&::-webkit-scrollbar': { width: 4 }, '&::-webkit-scrollbar-thumb': { bgcolor: '#4a4a6a', borderRadius: 2 } }}>
                          {(() => {
                            const activeInputFields = (config.selected_fields && config.selected_fields.length > 0)
                              ? config.selected_fields
                              : (config.parsed_fields || []).map((f: ParsedField) => f.name);
                            if (activeInputFields.length === 0) {
                              return <Typography sx={{ fontSize: 12.5, color: '#94a3b8', p: 1 }}>No fields available</Typography>;
                            }
                            return activeInputFields.map((fieldName: string, idx: number) => (
                            <Box key={idx} onDoubleClick={() => {
                              const textarea = document.querySelector('textarea[placeholder*="input"]') as HTMLTextAreaElement;
                              if (textarea) {
                                const start = textarea.selectionStart;
                                const end = textarea.selectionEnd;
                                const text = config.transformation_code || '';
                                setConfig({ ...config, transformation_code: text.substring(0, start) + `input.${fieldName}` + text.substring(end) });
                              }
                            }} sx={{ px: 1, py: 0.45, cursor: 'pointer', borderRadius: 0.5, '&:hover': { bgcolor: '#3a3a5a' } }}>
                              <Typography sx={{ fontSize: 13.5, color: '#4ade80', fontFamily: "'Cascadia Code', 'JetBrains Mono', 'Fira Code', 'Consolas', monospace" }}>input.{fieldName}</Typography>
                            </Box>
                          ));
                          })()}
                        </Box>
                      )}
                    </Box>

                    {/* Output Fields */}
                    <Box>
                      <Box onClick={() => setExpandedNodes(prev => ({ ...prev, outputFields: !prev.outputFields }))}
                        sx={{ display: 'flex', alignItems: 'center', gap: 0.5, p: 0.75, cursor: 'pointer', bgcolor: '#252540', '&:hover': { bgcolor: '#2a2a4a' } }}>
                        <ChevronRight sx={{ fontSize: 14, color: '#cbd5e1', transform: expandedNodes.outputFields ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }} />
                        <Output sx={{ fontSize: 14, color: '#f59e0b' }} />
                        <Typography sx={{ fontSize: 13.5, color: '#e2e8f0', fontWeight: 600 }}>Output Fields</Typography>
                      </Box>
                      {expandedNodes.outputFields && (
                        <Box sx={{ p: 0.5, maxHeight: 120, overflowY: 'auto', '&::-webkit-scrollbar': { width: 4 }, '&::-webkit-scrollbar-thumb': { bgcolor: '#4a4a6a', borderRadius: 2 } }}>
                          {(config.output_mappings || []).length === 0 ? (
                            <Typography sx={{ fontSize: 12.5, color: '#94a3b8', p: 1 }}>No output fields</Typography>
                          ) : config.output_mappings.map((mapping: any, idx: number) => (
                            <Box key={idx} onDoubleClick={() => {
                              const textarea = document.querySelector('textarea[placeholder*="input"]') as HTMLTextAreaElement;
                              if (textarea) {
                                const start = textarea.selectionStart;
                                const end = textarea.selectionEnd;
                                const text = config.transformation_code || '';
                                setConfig({ ...config, transformation_code: text.substring(0, start) + `output.${mapping.target}` + text.substring(end) });
                              }
                            }} sx={{ px: 1, py: 0.45, cursor: 'pointer', borderRadius: 0.5, '&:hover': { bgcolor: '#3a3a5a' } }}>
                              <Typography sx={{ fontSize: 13.5, color: '#fbbf24', fontFamily: "'Cascadia Code', 'JetBrains Mono', 'Fira Code', 'Consolas', monospace" }}>output.{mapping.target}</Typography>
                            </Box>
                          ))}
                        </Box>
                      )}
                    </Box>

                    {/* Variables */}
                    <Box sx={{ borderTop: '1px solid #3a3a5a' }}>
                      <Box onClick={() => setExpandedNodes(prev => ({ ...prev, variables: !prev.variables }))}
                        sx={{ display: 'flex', alignItems: 'center', gap: 0.5, p: 0.75, cursor: 'pointer', bgcolor: '#252540', borderBottom: expandedNodes.variables ? '1px solid #3a3a5a' : 'none', '&:hover': { bgcolor: '#2a2a4a' } }}>
                        <ChevronRight sx={{ fontSize: 14, color: '#cbd5e1', transform: expandedNodes.variables ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }} />
                        <DataObject sx={{ fontSize: 14, color: '#a855f7' }} />
                        <Typography sx={{ fontSize: 13.5, color: '#e2e8f0', fontWeight: 600 }}>Workflow Variables</Typography>
                      </Box>
                      {expandedNodes.variables && (
                        <Box sx={{ p: 0.5, maxHeight: 120, overflowY: 'auto', '&::-webkit-scrollbar': { width: 4 }, '&::-webkit-scrollbar-thumb': { bgcolor: '#4a4a6a', borderRadius: 2 } }}>
                          {(flowVariables || []).length === 0 ? (
                            <Typography sx={{ fontSize: 12.5, color: '#94a3b8', p: 1 }}>No variables defined</Typography>
                          ) : (flowVariables || []).map((v: FlowVariable, idx: number) => (
                            <Box key={idx} onDoubleClick={() => {
                              const textarea = document.querySelector('textarea[placeholder*="input"]') as HTMLTextAreaElement;
                              if (textarea) {
                                const start = textarea.selectionStart;
                                const end = textarea.selectionEnd;
                                const text = config.transformation_code || '';
                                setConfig({ ...config, transformation_code: text.substring(0, start) + `vars.${v.name}` + text.substring(end) });
                              }
                            }} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 1, py: 0.45, cursor: 'pointer', borderRadius: 0.5, '&:hover': { bgcolor: '#3a3a5a' } }}>
                              <Typography sx={{ fontSize: 13.5, color: '#d8b4fe', fontFamily: "'Cascadia Code', 'JetBrains Mono', 'Fira Code', 'Consolas', monospace" }}>vars.{v.name}</Typography>
                              <Typography sx={{ fontSize: 13.5, color: '#94a3b8' }}>{v.type}</Typography>
                            </Box>
                          ))}
                        </Box>
                      )}

                    {/* Global Variables */}
                    <Box sx={{ mt: 0.75, border: '1px solid #3a3a5a', borderRadius: 1, overflow: 'hidden' }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, p: 0.75, bgcolor: '#1e293b', borderBottom: '1px solid #3a3a5a' }}>
                        <Typography sx={{ fontSize: 13.5, color: '#38bdf8', fontWeight: 600 }}>Global Variables ({(globalVariables || []).length})</Typography>
                      </Box>
                      <Box sx={{ p: 0.5, bgcolor: '#161628' }}>
                        {(globalVariables || []).length === 0 ? (
                          <Typography sx={{ fontSize: 12.5, color: '#94a3b8', p: 1 }}>No global variables defined</Typography>
                        ) : (globalVariables || []).map((v: FlowVariable, idx: number) => (
                          <Box
                            key={idx}
                            onClick={() => {
                              const ta = document.querySelector('textarea') as HTMLTextAreaElement | null;
                              const text = config.transformation_code || '';
                              const start = ta ? ta.selectionStart : text.length;
                              const end = ta ? ta.selectionEnd : text.length;
                              setConfig({ ...config, transformation_code: text.substring(0, start) + `global.${v.name}` + text.substring(end) });
                            }}
                            sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 1, py: 0.5, borderRadius: 0.75, cursor: 'pointer', '&:hover': { bgcolor: '#252545' } }}
                          >
                            <Typography sx={{ fontSize: 13.5, color: '#38bdf8', fontFamily: "'Cascadia Code', 'JetBrains Mono', 'Fira Code', 'Consolas', monospace" }}>global.{v.name}</Typography>
                            <Typography sx={{ fontSize: 11.5, color: '#94a3b8' }}>{v.type || 'string'}</Typography>
                          </Box>
                        ))}
                      </Box>
                    </Box>
                    </Box>
                  </Box>

                  {/* Code Editor */}
                  <Box sx={{ flex: 1 }}>
                    <TextField fullWidth multiline rows={12} value={config.transformation_code}
                      onChange={(e) => setConfig({ ...config, transformation_code: e.target.value })}
                      placeholder={(config.code_language || 'javascript') === 'python'
                        ? `# input - dict with all fields (also input.fieldName)\n# output - dict to populate (or return a dict)\n# vars / global_vars - workflow & global variables\n\noutput['fullName'] = f"{input.get('firstName', '')} {input.get('lastName', '')}".strip()\noutput['isAdult'] = (input.get('age') or 0) >= 18`
                        : `// input - input object with all fields\n// output - output object to return\n\nconst result = {\n  fullName: input.firstName + ' ' + input.lastName,\n  isAdult: input.age >= 18,\n};\n\nreturn result;`}
                      inputProps={{ spellCheck: false }}
                      sx={{ ...inputSx, '& .MuiInputBase-root': { bgcolor: '#121224' }, '& .MuiInputBase-input': { fontFamily: "'Cascadia Code', 'JetBrains Mono', 'Fira Code', 'Consolas', monospace", fontSize: 14, lineHeight: 1.65, letterSpacing: '0.02em', color: '#f8fafc', WebkitFontSmoothing: 'antialiased', direction: 'ltr', textAlign: 'left' } }}
                    />
                  </Box>
                </Box>
              </Box>
            )}
          </Box>
  );
}
