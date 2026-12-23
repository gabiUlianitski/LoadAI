import React, { useState } from 'react';
import {
  Box, Typography, TextField, Button, IconButton, Tabs, Tab, Select, MenuItem,
  FormControl, Chip, CircularProgress, Switch,
} from '@mui/material';
import {
  Delete, Check, Tune, PlayArrow, Refresh, Home as HomeIcon, Language as LanguageIcon,
} from '@mui/icons-material';
import { showToast } from '../../UiDialogProvider';
import type { FlowVariable } from '../dialogs/ApiRequestDialog';

interface ApiRequestHttpPanelProps {
  mode: 'internal' | 'external';
  config: Record<string, any>;
  setConfig: React.Dispatch<React.SetStateAction<Record<string, any>>>;
  availableApis: any[];
  loadingApis: boolean;
  apiFields: string[];
  loadingFields: boolean;
  flowVariables: FlowVariable[];
  outputMappings: { field: string; variable: string }[];
  setOutputMappings: React.Dispatch<React.SetStateAction<{ field: string; variable: string }[]>>;
  externalApiFields: string[];
  setExternalApiFields: React.Dispatch<React.SetStateAction<string[]>>;
  externalApiRawData: any;
  setExternalApiRawData: React.Dispatch<React.SetStateAction<any>>;
  onOpenJsonBuilder: (field: { name: string; label: string }) => void;
  inputSx: any;
}

export function ApiRequestModeBar({ mode, setMode }: { mode: 'internal' | 'external'; setMode: (m: 'internal' | 'external') => void }) {
  return (
    <Box sx={{ display: 'flex', bgcolor: '#252540', borderBottom: '1px solid #3a3a5a' }}>
      <Box
        onClick={() => setMode('internal')}
        sx={{
          flex: 1, py: 1.5, px: 3, textAlign: 'center', cursor: 'pointer',
          bgcolor: mode === 'internal' ? '#3a3a5a' : 'transparent',
          borderBottom: mode === 'internal' ? '3px solid #8b5cf6' : '3px solid transparent',
          transition: 'all 0.2s', '&:hover': { bgcolor: '#3a3a5a' },
        }}
      >
        <Typography sx={{ fontSize: 14, fontWeight: 600, color: mode === 'internal' ? '#fff' : '#8080a0', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 0.75 }}>
          <HomeIcon sx={{ fontSize: 17 }} /> Internal API
        </Typography>
        <Typography sx={{ fontSize: 11, color: '#7070a0' }}>System registered APIs</Typography>
      </Box>
      <Box
        onClick={() => setMode('external')}
        sx={{
          flex: 1, py: 1.5, px: 3, textAlign: 'center', cursor: 'pointer',
          bgcolor: mode === 'external' ? '#3a3a5a' : 'transparent',
          borderBottom: mode === 'external' ? '3px solid #8b5cf6' : '3px solid transparent',
          transition: 'all 0.2s', '&:hover': { bgcolor: '#3a3a5a' },
        }}
      >
        <Typography sx={{ fontSize: 14, fontWeight: 600, color: mode === 'external' ? '#fff' : '#8080a0', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 0.75 }}>
          <LanguageIcon sx={{ fontSize: 17 }} /> External API
        </Typography>
        <Typography sx={{ fontSize: 11, color: '#7070a0' }}>Custom HTTP requests</Typography>
      </Box>
    </Box>
  );
}

export function ApiRequestHttpPanel({
  mode, config, setConfig, availableApis, loadingApis, apiFields, loadingFields,
  flowVariables, outputMappings, setOutputMappings, externalApiFields, setExternalApiFields,
  externalApiRawData, setExternalApiRawData, onOpenJsonBuilder, inputSx,
}: ApiRequestHttpPanelProps) {
  const [externalTab, setExternalTab] = useState(0);
  const [loadingExternalFields, setLoadingExternalFields] = useState(false);
  const [externalApiError, setExternalApiError] = useState<string | null>(null);
  const selectedApi = (availableApis || []).find((a) => a.api_key === config.internal_api_key);
  const handleAddMapping = () => {
    setOutputMappings([...outputMappings, { field: '', variable: '' }]);
  };

  const handleRemoveMapping = (index: number) => {
    setOutputMappings(outputMappings.filter((_, i) => i !== index));
  };

  const handleMappingChange = (index: number, key: 'field' | 'variable', value: string) => {
    const updated = [...outputMappings];
    updated[index][key] = value;
    setOutputMappings(updated);
  };


  // Test external API and extract response fields
  const testExternalApi = async () => {
    if (!config.url) {
      setExternalApiError('URL is required');
      return;
    }
    
    setLoadingExternalFields(true);
    setExternalApiError(null);
    
    try {
      // Build headers
      let headers: Record<string, string> = { 'Content-Type': 'application/json' };
      try {
        if (config.headers) {
          headers = { ...headers, ...JSON.parse(config.headers) };
        }
      } catch (e) {
        // Invalid JSON headers, use defaults
      }
      
      // Add auth if configured
      if (config.auth_type === 'Bearer Token' && config.auth_token) {
        headers[config.auth_header || 'Authorization'] = `Bearer ${config.auth_token}`;
      } else if (config.auth_type === 'API Key' && config.auth_token) {
        headers[config.auth_header || 'X-API-Key'] = config.auth_token;
      }
      
      const response = await fetch(config.url, {
        method: config.method || 'GET',
        headers,
        body: config.method !== 'GET' && config.body ? config.body : undefined,
      });
      
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      
      const data = await response.json();
      
      // Extract field names from response
      const extractFields = (obj: any, prefix = ''): string[] => {
        const fields: string[] = [];
        if (Array.isArray(obj)) {
          if (obj.length > 0) {
            fields.push(...extractFields(obj[0], prefix ? `${prefix}[]` : '[]'));
          }
        } else if (obj && typeof obj === 'object') {
          for (const key of Object.keys(obj)) {
            const path = prefix ? `${prefix}.${key}` : key;
            fields.push(path);
            if (typeof obj[key] === 'object' && obj[key] !== null) {
              fields.push(...extractFields(obj[key], path));
            }
          }
        }
        return fields;
      };
      
      const fields = extractFields(data);
      const sampleSlice = Array.isArray(data) ? data.slice(0, 50) : data;
      setExternalApiFields(fields);
      setExternalApiRawData(sampleSlice);
      setConfig({ ...config, external_api_fields: fields, external_api_sample: sampleSlice });
      
    } catch (err: any) {
      console.error('Failed to test external API:', err);
      setExternalApiError(err.message || 'API check error');
      setExternalApiFields([]);
    } finally {
      setLoadingExternalFields(false);
    }
  };


  return (
    mode === 'internal' ? (
          /* Internal API Mode - Full Features */
          <Box sx={{ height: '100%' }}>
            {/* API Selection with inline status */}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 2 }}>
              <FormControl size="small" sx={{ flex: 1 }}>
                <Select
                  value={config.internal_api_key || ''}
                  onChange={(e) => {
                    const selectedApiKey = e.target.value;
                    const selectedApi = (availableApis || []).find(a => a.api_key === selectedApiKey);
                    setConfig({ 
                      ...config, 
                      internal_api_key: selectedApiKey,
                      internal_api_endpoint: selectedApi?.endpoint || '',
                      internal_api_method: selectedApi?.method || 'GET',
                    });
                  }}
                  displayEmpty
                  sx={{
                    bgcolor: '#2a2a42',
                    color: '#ffffff',
                    '& .MuiOutlinedInput-notchedOutline': { borderColor: '#4a4a6a' },
                    '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#6366f1' },
                    '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: '#8b5cf6' },
                    '& .MuiSelect-icon': { color: '#a0a0c0' },
                  }}
                  MenuProps={{
                    PaperProps: {
                      sx: {
                        bgcolor: '#2a2a42',
                        border: '1px solid #4a4a6a',
                        maxHeight: 350,
                        '& .MuiMenuItem-root': {
                          color: '#e0e0e0',
                          py: 1.5,
                          '&:hover': { bgcolor: '#3a3a5a' },
                          '&.Mui-selected': { bgcolor: '#4a4a6a', '&:hover': { bgcolor: '#5a5a7a' } },
                        },
                      },
                    },
                  }}
                >
                  <MenuItem value="" disabled>
                    <em style={{ color: '#8080a0' }}>{loadingApis ? 'Loading APIs...' : 'Select API...'}</em>
                  </MenuItem>
                  {(availableApis || []).map((api) => (
                    <MenuItem key={api.api_key} value={api.api_key}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, width: '100%' }}>
                        <Chip
                          label={api.method}
                          size="small"
                          sx={{
                            fontSize: 10, height: 20, minWidth: 45,
                            bgcolor: api.method === 'GET' ? '#22c55e' :
                                    api.method === 'POST' ? '#3b82f6' :
                                    api.method === 'PUT' ? '#f59e0b' :
                                    api.method === 'DELETE' ? '#ef4444' : '#6b7280',
                            color: '#fff',
                          }}
                        />
                        <Typography sx={{ fontSize: 13, color: '#e0e0e0' }}>{api.display_name || api.name}</Typography>
                      </Box>
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
              
              {/* Status indicators - only show when API selected */}
              {selectedApi && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  {loadingFields ? (
                    <CircularProgress size={16} sx={{ color: '#8b5cf6' }} />
                  ) : apiFields.length > 0 && (
                    <Chip 
                      label={`${apiFields.length} fields`} 
                      size="small" 
                      color="success"
                      sx={{ fontSize: 10, height: 22 }}
                    />
                  )}
                  <Chip 
                    label="Downstream Ready" 
                    size="small" 
                    sx={{ fontSize: 10, height: 22, bgcolor: 'rgba(34, 197, 94, 0.2)', color: '#4ade80', border: '1px solid rgba(34, 197, 94, 0.4)' }}
                  />
                </Box>
              )}
            </Box>

            {selectedApi && (
              <>
                {apiFields.length > 0 && (() => {
                  const sel: string[] = Array.isArray(config.selected_fields) ? config.selected_fields : apiFields;
                  const toggleField = (fname: string) => {
                    const next = sel.includes(fname) ? sel.filter((x) => x !== fname) : [...sel, fname];
                    setConfig({
                      ...config,
                      selected_fields: next,
                      output_fields: next,
                      parsed_fields: next.map((name) => ({ name, type: 'string', sample: '' })),
                    });
                  };
                  return (
                    <Box sx={{ mb: 2.5, p: 1.75, bgcolor: '#17172b', borderRadius: 2, border: '1px solid #323252' }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
                        <Box>
                          <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e2e8f0' }}>
                            Downstream Output Fields ({sel.length} of {apiFields.length} selected)
                          </Typography>
                          <Typography sx={{ fontSize: 11, color: '#94a3b8' }}>
                            Passed automatically to connected downstream components (no variables required)
                          </Typography>
                        </Box>
                        <Box sx={{ display: 'flex', gap: 1 }}>
                          <Typography onClick={() => setConfig({ ...config, selected_fields: apiFields, output_fields: apiFields, parsed_fields: apiFields.map((name) => ({ name, type: 'string', sample: '' })) })} sx={{ fontSize: 11, color: '#818cf8', cursor: 'pointer', fontWeight: 600 }}>All</Typography>
                          <Typography sx={{ fontSize: 11, color: '#475569' }}>|</Typography>
                          <Typography onClick={() => setConfig({ ...config, selected_fields: [], output_fields: [], parsed_fields: [] })} sx={{ fontSize: 11, color: '#94a3b8', cursor: 'pointer' }}>None</Typography>
                        </Box>
                      </Box>
                      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mt: 1 }}>
                        {apiFields.map((f) => {
                          const active = sel.includes(f);
                          return (
                            <Chip
                              key={f}
                              label={f}
                              size="small"
                              onClick={() => toggleField(f)}
                              icon={active ? <Check sx={{ fontSize: '14px !important', color: '#4ade80 !important' }} /> : undefined}
                              sx={{
                                fontFamily: 'monospace',
                                fontSize: 12,
                                bgcolor: active ? 'rgba(99, 102, 241, 0.22)' : '#10101e',
                                color: active ? '#e0e7ff' : '#64748b',
                                border: active ? '1px solid rgba(129, 140, 248, 0.5)' : '1px solid #2e2e4a',
                                cursor: 'pointer',
                                '&:hover': { borderColor: '#818cf8' },
                              }}
                            />
                          );
                        })}
                      </Box>
                    </Box>
                  );
                })()}

                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.25 }}>
                  <Typography sx={{ fontSize: 12, color: '#94a3b8', fontWeight: 500 }}>
                    Map Results to Flow Variables (Optional)
                  </Typography>
                  {apiFields.length > 0 && (
                    <Button
                      size="small"
                      startIcon={<Tune sx={{ fontSize: 14 }} />}
                      onClick={() => {
                        const targetFields = (Array.isArray(config.selected_fields) && config.selected_fields.length > 0)
                          ? config.selected_fields
                          : apiFields;
                        const mapped = targetFields.map((f) => {
                          const fl = f.toLowerCase();
                          const match = flowVariables.find(
                            (v) => v.name.toLowerCase() === fl || v.name.toLowerCase() === `api_${fl}` || v.name.toLowerCase().endsWith(`_${fl}`)
                          );
                          return { field: f, variable: match ? match.name : `api_${f}` };
                        });
                        setOutputMappings(mapped);
                        showToast(`Auto-mapped ${mapped.length} field(s) to variables`, 'success');
                      }}
                      sx={{
                        fontSize: 11.5,
                        py: 0.25,
                        px: 1.25,
                        textTransform: 'none',
                        fontWeight: 600,
                        color: '#c4b5fd',
                        bgcolor: 'rgba(139, 92, 246, 0.16)',
                        border: '1px solid rgba(139, 92, 246, 0.4)',
                        '&:hover': { bgcolor: 'rgba(139, 92, 246, 0.28)' },
                      }}
                    >
                      Auto-Map
                    </Button>
                  )}
                </Box>
                
                {outputMappings.map((mapping, index) => (
                  <Box key={index} sx={{ display: 'flex', gap: 1.5, mb: 1.5, alignItems: 'center' }}>
                    <FormControl size="small" sx={{ flex: 1 }}>
                      <Select
                        value={mapping.field}
                        onChange={(e) => handleMappingChange(index, 'field', e.target.value)}
                        displayEmpty
                        sx={{
                          bgcolor: '#2a2a42',
                          color: '#ffffff',
                          '& .MuiOutlinedInput-notchedOutline': { borderColor: '#4a4a6a' },
                          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#6366f1' },
                          '& .MuiSelect-icon': { color: '#a0a0c0' },
                        }}
                        MenuProps={{
                          PaperProps: {
                            sx: { 
                              bgcolor: '#2a2a42', 
                              border: '1px solid #4a4a6a', 
                              '& .MuiMenuItem-root': { 
                                color: '#e0e0e0',
                                '&:hover': { bgcolor: '#3a3a5a' },
                              } 
                            },
                          },
                        }}
                      >
                        <MenuItem value="" disabled>
                          <em style={{ color: '#8080a0' }}>Field from API</em>
                        </MenuItem>
                        {apiFields.map((field) => (
                          <MenuItem key={field} value={field}>{field}</MenuItem>
                        ))}
                      </Select>
                    </FormControl>

                    <Typography sx={{ color: '#6070a0', fontSize: 18 }}>→</Typography>

                    <FormControl size="small" sx={{ flex: 1 }}>
                      <Select
                        value={mapping.variable}
                        onChange={(e) => handleMappingChange(index, 'variable', e.target.value)}
                        displayEmpty
                        sx={{
                          bgcolor: '#2a2a42',
                          color: '#ffffff',
                          '& .MuiOutlinedInput-notchedOutline': { borderColor: '#4a4a6a' },
                          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#6366f1' },
                          '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: '#8b5cf6' },
                          '& .MuiSelect-icon': { color: '#a0a0c0' },
                        }}
                        MenuProps={{
                          PaperProps: {
                            sx: {
                              bgcolor: '#2a2a42',
                              border: '1px solid #4a4a6a',
                              '& .MuiMenuItem-root': {
                                color: '#e0e0e0',
                                '&:hover': { bgcolor: '#3a3a5a' },
                                '&.Mui-selected': { bgcolor: '#4a4a6a' },
                              },
                            },
                          },
                        }}
                      >
                        <MenuItem value="" disabled>
                          <em style={{ color: '#8080a0' }}>Select variable...</em>
                        </MenuItem>
                        {mapping.variable && !flowVariables.some((v) => v.name === mapping.variable) && (
                          <MenuItem key={mapping.variable} value={mapping.variable}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                              <Chip label="auto" size="small" sx={{ fontSize: 9, height: 18, bgcolor: '#8b5cf6', color: '#fff' }} />
                              <span>{mapping.variable}</span>
                            </Box>
                          </MenuItem>
                        )}
                        {flowVariables.map((v) => (
                          <MenuItem key={v.name} value={v.name}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                              <Chip 
                                label={v.type} 
                                size="small" 
                                sx={{ 
                                  fontSize: 9, 
                                  height: 18,
                                  bgcolor: v.type === 'string' ? '#3b82f6' :
                                          v.type === 'int' ? '#22c55e' :
                                          v.type === 'json' ? '#f59e0b' :
                                          v.type === 'array' ? '#8b5cf6' : '#6b7280',
                                  color: '#fff',
                                }} 
                              />
                              <span>{v.name}</span>
                            </Box>
                          </MenuItem>
                        ))}
                      </Select>
                    </FormControl>

                    <IconButton
                      size="small"
                      onClick={() => handleRemoveMapping(index)}
                      sx={{ color: '#ef4444' }}
                    >
                      <Delete fontSize="small" />
                    </IconButton>
                  </Box>
                ))}

                <Button
                  size="small"
                  startIcon={<span>+</span>}
                  onClick={handleAddMapping}
                  sx={{ color: '#8b5cf6', mt: 1 }}
                >
                  Add Mapping
                </Button>
              </>
            )}
          </Box>
        ) : mode === 'external' ? (
          /* External API Mode - Full Features */
          <Box sx={{ height: '100%' }}>
            <Tabs value={externalTab} onChange={(_, v) => setExternalTab(v)} sx={{
              mb: 2,
              '& .MuiTab-root': { 
                color: '#8080a0', fontWeight: 500, fontSize: 13, textTransform: 'none',
                '&.Mui-selected': { color: '#fff' } 
              },
              '& .MuiTabs-indicator': { bgcolor: '#8b5cf6', height: 2 },
            }}>
              <Tab label="Basic" />
              <Tab label="Auth" />
              <Tab label="Advanced" />
              <Tab label="Results" />
            </Tabs>

            {/* Basic Tab */}
            {externalTab === 0 && (() => {
              const curMethod = String(config.method || 'GET').toUpperCase();
              const methodColors: Record<string, { bg: string; fg: string }> = {
                GET: { bg: 'rgba(34, 197, 94, 0.18)', fg: '#4ade80' },
                POST: { bg: 'rgba(59, 130, 246, 0.18)', fg: '#60a5fa' },
                PUT: { bg: 'rgba(245, 158, 11, 0.18)', fg: '#fbbf24' },
                PATCH: { bg: 'rgba(168, 85, 247, 0.18)', fg: '#c084fc' },
                DELETE: { bg: 'rgba(239, 68, 68, 0.18)', fg: '#f87171' },
              };
              const mStyle = methodColors[curMethod] || methodColors.GET;
              const formatJson = (key: 'headers' | 'body') => {
                const fallback = key === 'headers' ? '{\n  "Content-Type": "application/json"\n}' : '{}';
                const raw = String(config[key] ?? fallback).trim() || fallback;
                try { setConfig({ ...config, [key]: JSON.stringify(JSON.parse(raw), null, 2) }); }
                catch { showToast('Invalid JSON syntax', 'error'); }
              };
              return (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <Box sx={{ p: 1.75, bgcolor: '#17172b', border: '1px solid #323252', borderRadius: 2 }}>
                    <Typography sx={{ fontSize: 11, color: '#94a3b8', mb: 1, fontWeight: 600, textTransform: 'uppercase' }}>
                      Endpoint Request <span style={{ color: '#ef4444' }}>*</span>
                    </Typography>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <FormControl size="small" sx={{ minWidth: 108 }}>
                        <Select value={curMethod} onChange={(e) => setConfig({ ...config, method: e.target.value })}
                          sx={{ bgcolor: mStyle.bg, color: mStyle.fg, fontWeight: 700, fontFamily: 'monospace', fontSize: 13, '& .MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(139,92,246,0.35)' }, '& .MuiSelect-icon': { color: mStyle.fg } }}
                          MenuProps={{ sx: { zIndex: 2000 }, PaperProps: { sx: { bgcolor: '#1e1e36', border: '1px solid #3d3d5c' } } }}>
                          {['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map(m => <MenuItem key={m} value={m} sx={{ fontFamily: 'monospace', fontWeight: 700, color: methodColors[m].fg }}>{m}</MenuItem>)}
                        </Select>
                      </FormControl>
                      <TextField fullWidth size="small" value={config.url || ''} onChange={(e) => setConfig({ ...config, url: e.target.value })}
                        placeholder="Enter endpoint URL (https://...)"
                        sx={{ ...inputSx, '& .MuiOutlinedInput-root': { bgcolor: '#10101e', color: '#f8fafc', fontFamily: 'monospace', fontSize: 13 } }} />
                      <Button variant="contained" size="small" startIcon={<PlayArrow sx={{ fontSize: 16 }} />}
                        disabled={loadingExternalFields || !String(config.url || '').trim()}
                        onClick={() => { setExternalTab(3); testExternalApi(); }}
                        sx={{ px: 2, py: 0.9, textTransform: 'none', fontWeight: 600, background: 'linear-gradient(135deg, #6366f1, #8b5cf6)' }}>
                        Test
                      </Button>
                    </Box>
                  </Box>

                  <Box sx={{ p: 1.75, bgcolor: '#17172b', border: '1px solid #323252', borderRadius: 2 }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                      <Typography sx={{ fontSize: 11, color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase' }}>Request Headers (JSON)</Typography>
                      <Button size="small" onClick={() => formatJson('headers')} sx={{ fontSize: 11, py: 0.15, px: 1, minWidth: 0, textTransform: 'none', color: '#a5b4fc' }}>Format JSON</Button>
                    </Box>
                    <TextField fullWidth size="small" multiline minRows={2} maxRows={5}
                      value={config.headers ?? '{\n  "Content-Type": "application/json"\n}'}
                      onChange={(e) => setConfig({ ...config, headers: e.target.value })}
                      placeholder="{}"
                      sx={{ ...inputSx, '& .MuiOutlinedInput-root': { bgcolor: '#10101e' }, '& .MuiInputBase-input': { fontFamily: 'monospace', fontSize: 12.5 } }} />
                  </Box>

                  <Box sx={{ p: 1.75, bgcolor: '#17172b', border: '1px solid #323252', borderRadius: 2 }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                      <Typography sx={{ fontSize: 11, color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase' }}>Request Body (JSON)</Typography>
                      <Box sx={{ display: 'flex', gap: 1 }}>
                        <Button size="small" onClick={() => formatJson('body')} sx={{ fontSize: 11, py: 0.15, px: 1, minWidth: 0, textTransform: 'none', color: '#a5b4fc' }}>Format JSON</Button>
                        <Button size="small" onClick={() => onOpenJsonBuilder({ name: 'body', label: 'Request Body (JSON)' })} sx={{ fontSize: 11, py: 0.15, px: 1, minWidth: 0, textTransform: 'none', color: '#c4b5fd', fontFamily: 'monospace', fontWeight: 600 }}>fx Builder</Button>
                      </Box>
                    </Box>
                    <TextField fullWidth size="small" multiline minRows={4} maxRows={8}
                      value={config.body || ''}
                      onChange={(e) => setConfig({ ...config, body: e.target.value })}
                      placeholder="{}"
                      sx={{ ...inputSx, '& .MuiOutlinedInput-root': { bgcolor: '#10101e' }, '& .MuiInputBase-input': { fontFamily: 'monospace', fontSize: 12.5 } }} />
                  </Box>
                </Box>
              );
            })()}

            {/* Auth Tab */}
            {externalTab === 1 && (
              <Box>
                <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>Auth Type</Typography>
                <FormControl fullWidth size="small" sx={{ mb: 2.5 }}>
                  <Select 
                    value={config.auth_type || 'None'} 
                    onChange={(e) => setConfig({ ...config, auth_type: e.target.value })} 
                    sx={inputSx}
                    MenuProps={{ sx: { zIndex: 2000 }, PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#e0e0e0' } } } }}
                  >
                    {['None', 'Bearer Token', 'API Key', 'Basic Auth'].map(t => <MenuItem key={t} value={t}>{t}</MenuItem>)}
                  </Select>
                </FormControl>

                {config.auth_type && config.auth_type !== 'None' && (
                  <>
                    <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>Token/Key</Typography>
                    <TextField
                      fullWidth size="small" type="password"
                      value={config.auth_token || ''}
                      onChange={(e) => setConfig({ ...config, auth_token: e.target.value })}
                      placeholder="Your API key or token"
                      sx={{ ...inputSx, mb: 2.5 }}
                    />

                    <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>Auth Header Name</Typography>
                    <TextField
                      fullWidth size="small"
                      value={config.auth_header || 'Authorization'}
                      onChange={(e) => setConfig({ ...config, auth_header: e.target.value })}
                      placeholder="X-API-Key"
                      sx={inputSx}
                    />
                  </>
                )}
              </Box>
            )}

            {/* Advanced Tab */}
            {externalTab === 2 && (
              <Box>
                <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>Timeout (seconds)</Typography>
                <TextField
                  fullWidth size="small" type="number"
                  value={config.timeout || 30}
                  onChange={(e) => setConfig({ ...config, timeout: parseInt(e.target.value) || 30 })}
                  sx={{ ...inputSx, mb: 2.5 }}
                />

                <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>Retries</Typography>
                <TextField
                  fullWidth size="small" type="number"
                  value={config.retries || 3}
                  onChange={(e) => setConfig({ ...config, retries: parseInt(e.target.value) || 0 })}
                  sx={{ ...inputSx, mb: 2.5 }}
                />

                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
                  <Box>
                    <Typography sx={{ fontSize: 12, color: '#b0b0d0', fontWeight: 500 }}>Follow Redirects</Typography>
                  </Box>
                  <Switch
                    checked={config.follow_redirects !== false}
                    onChange={(e) => setConfig({ ...config, follow_redirects: e.target.checked })}
                    sx={{
                      '& .MuiSwitch-switchBase.Mui-checked': { color: '#8b5cf6' },
                      '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': { backgroundColor: '#6366f1' },
                    }}
                  />
                </Box>

                <Typography sx={{ fontSize: 12, color: '#b0b0d0', mb: 0.75, fontWeight: 500 }}>Output Variable</Typography>
                <TextField
                  fullWidth size="small"
                  value={config.external_output_variable || ''}
                  onChange={(e) => setConfig({ ...config, external_output_variable: e.target.value })}
                  placeholder="api_response"
                  sx={inputSx}
                />
                <Typography sx={{ fontSize: 11, color: '#7070a0', mt: 0.5 }}>
                  Variable name to store the response
                </Typography>
              </Box>
            )}

            {/* Results Tab */}
            {externalTab === 3 && (
              <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                {/* Test API Button */}
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 2 }}>
                  <Button
                    variant="contained"
                    startIcon={loadingExternalFields ? <CircularProgress size={16} color="inherit" /> : <Refresh />}
                    onClick={testExternalApi}
                    disabled={loadingExternalFields || !config.url}
                    sx={{
                      background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)',
                      '&:disabled': { bgcolor: '#4a4a6a' },
                    }}
                  >
                    {loadingExternalFields ? 'Checking...' : 'Load fields from API'}
                  </Button>
                  
                  {externalApiFields.length > 0 && (
                    <Chip 
                      label={`${externalApiFields.length} fields found`} 
                      size="small" 
                      color="success"
                      sx={{ fontSize: 11 }}
                    />
                  )}
                </Box>
                
                {externalApiError && (
                  <Box sx={{ p: 1.5, bgcolor: 'rgba(239, 68, 68, 0.1)', borderRadius: 1, border: '1px solid #ef4444', mb: 2 }}>
                    <Typography sx={{ fontSize: 12, color: '#ef4444' }}>
                      ⚠️ {externalApiError}
                    </Typography>
                  </Box>
                )}
                
                {!config.url && (
                  <Box sx={{ p: 1.5, bgcolor: '#252540', borderRadius: 1, border: '1px solid #3a3a5a', mb: 2 }}>
                    <Typography sx={{ fontSize: 12, color: '#f59e0b' }}>
                      💡 Set the URL in the Basic tab before loading the fields
                    </Typography>
                  </Box>
                )}

                {(externalApiRawData !== null || externalApiFields.length > 0) && (() => {
                  const topLimit = Math.max(1, Number(config.preview_limit ?? 5) || 5);
                  const recordsList = Array.isArray(externalApiRawData)
                    ? externalApiRawData
                    : (externalApiRawData && typeof externalApiRawData === 'object'
                        ? (externalApiRawData.records || externalApiRawData.items || externalApiRawData.data || externalApiRawData.results || null)
                        : null);
                  const slicedPreview = Array.isArray(recordsList)
                    ? recordsList.slice(0, topLimit)
                    : externalApiRawData;
                  const totalCount = Array.isArray(recordsList) ? recordsList.length : (externalApiRawData ? 1 : 0);

                  return (
                    <Box sx={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', p: 1.5, bgcolor: '#252540', borderRadius: 1, border: '1px solid #3a3a5a', mb: 1.5, gap: 2 }}>
                        <Typography sx={{ fontSize: 12, color: '#22c55e', fontWeight: 500 }}>
                          {Array.isArray(recordsList)
                            ? `Showing top ${Math.min(topLimit, totalCount)} of ${totalCount} JSON records`
                            : 'JSON Response Preview'}
                        </Typography>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                          <Typography sx={{ fontSize: 12, color: '#b0b0d0' }}>Top</Typography>
                          <TextField
                            type="number"
                            size="small"
                            inputProps={{ min: 1, max: 100 }}
                            value={config.preview_limit ?? 5}
                            onChange={(e) => setConfig({ ...config, preview_limit: Math.max(1, parseInt(e.target.value || '5', 10) || 5) })}
                            sx={{
                              width: 72,
                              '& .MuiOutlinedInput-root': {
                                bgcolor: '#1e1e32',
                                color: '#fff',
                                fontSize: 12,
                                '& fieldset': { borderColor: '#4a4a6a' },
                              },
                              '& input': { py: 0.6, px: 1, textAlign: 'center' },
                            }}
                          />
                          <Typography sx={{ fontSize: 12, color: '#b0b0d0' }}>results</Typography>
                        </Box>
                      </Box>

                      <Box
                        component="pre"
                        sx={{
                          m: 0,
                          p: 1.5,
                          flex: 1,
                          minHeight: 220,
                          maxHeight: 340,
                          overflow: 'auto',
                          bgcolor: '#161628',
                          color: '#e2e8f0',
                          border: '1px solid #3a3a5a',
                          borderRadius: 1.5,
                          fontFamily: 'monospace',
                          fontSize: 12,
                          lineHeight: 1.5,
                          whiteSpace: 'pre-wrap',
                          wordBreak: 'break-word',
                        }}
                      >
                        {slicedPreview !== null && slicedPreview !== undefined
                          ? JSON.stringify(slicedPreview, null, 2)
                          : 'Click "Load fields from API" to preview JSON results.'}
                      </Box>
                    </Box>
                  );
                })()}
              </Box>
            )}
          </Box>
        ) : null
  );
}
