import React, { useState } from 'react';
import { Box, Typography, Button, FormControl, Select, MenuItem, Chip, CircularProgress } from '@mui/material';

export interface SchemaPreviewData {
  connectorId: string;
  fileName: string;
  columns: { name: string; sample: string }[];
  rows: Record<string, any>[];
}

interface ColumnSchemaPreviewFieldProps {
  field: any;
  config: Record<string, any>;
  setConfig: React.Dispatch<React.SetStateAction<Record<string, any>>>;
  schemaPreview: SchemaPreviewData | null;
  schemaLoading: boolean;
  schemaError: string | null;
  inputSx: any;
}

export function ColumnSchemaPreviewField({
  field, config, setConfig, schemaPreview, schemaLoading, schemaError, inputSx,
}: ColumnSchemaPreviewFieldProps) {
  const [showSampleRows, setShowSampleRows] = useState(true);
  return (
                  <Box>
                    {schemaPreview?.fileName?.toLowerCase().endsWith('.pdf') ? (
                      <Box sx={{ px: 1.5, py: 1, borderRadius: 1, bgcolor: '#1c1c32', border: '1px solid #35355a' }}>
                        <Typography sx={{ fontSize: 12.5, color: '#c4b5fd', fontWeight: 600 }}>
                          {field.name === 'text_column'
                            ? 'PDF Document ? all extracted text chunks are parsed automatically'
                            : 'Not applicable for PDF documents (unsupervised single-column mode)'}
                        </Typography>
                      </Box>
                    ) : (
                    <FormControl fullWidth size="small">
                      <Select
                        displayEmpty
                        value={config[field.name] ?? field.default ?? ''}
                        onChange={(e) => setConfig({ ...config, [field.name]: e.target.value })}
                        sx={inputSx}
                        MenuProps={{ sx: { zIndex: 2000 }, PaperProps: { sx: { bgcolor: '#2a2a42', maxWidth: 520, '& .MuiMenuItem-root': { color: '#e0e0e0' } } } }}
                      >
                        {field.allowEmpty && (
                          <MenuItem value="">
                            <em style={{ color: '#9090b8' }}>None (unsupervised / single-column mode)</em>
                          </MenuItem>
                        )}
                        {(schemaPreview?.columns || []).map((col) => (
                          <MenuItem key={col.name} value={col.name}>
                            <Box sx={{ display: 'flex', flexDirection: 'column', py: 0.25, overflow: 'hidden' }}>
                              <Typography sx={{ fontSize: 13, fontWeight: 600, color: '#ffffff' }}>{col.name}</Typography>
                              {col.sample && (
                                <Typography sx={{ fontSize: 11, color: '#9a9ec4', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  Sample: "{col.sample}"
                                </Typography>
                              )}
                            </Box>
                          </MenuItem>
                        ))}
                        {config[field.name] && !(schemaPreview?.columns || []).some((c) => c.name === config[field.name]) && (
                          <MenuItem value={config[field.name]}>{config[field.name]}</MenuItem>
                        )}
                      </Select>
                    </FormControl>
                    )}

                    {field.name === 'text_column' && (
                      <Box sx={{ mt: 1 }}>
                        {schemaLoading ? (
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <CircularProgress size={14} />
                            <Typography sx={{ fontSize: 11, color: '#9a9ec4' }}>Inspecting sample rows...</Typography>
                          </Box>
                        ) : schemaError ? (
                          <Typography sx={{ fontSize: 11, color: '#ff8a80' }}>{schemaError}</Typography>
                        ) : schemaPreview && schemaPreview.rows.length > 0 ? (
                          <Box sx={{ bgcolor: '#171728', border: '1px solid #2e2e4a', borderRadius: 1, p: 1 }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                              <Typography sx={{ fontSize: 11, color: '#a5b4fc', fontWeight: 600 }}>
                                Detected {schemaPreview.columns.length} field(s) from {schemaPreview.fileName}
                              </Typography>
                              <Button
                                size="small"
                                onClick={() => setShowSampleRows((v) => !v)}
                                sx={{ fontSize: 11, py: 0, px: 1, minWidth: 0, color: '#c4b5fd', textTransform: 'none' }}
                              >
                                {showSampleRows ? 'Hide Sample Rows' : `Preview Sample (${schemaPreview.rows.length} rows)`}
                              </Button>
                            </Box>
                            {showSampleRows && (
                              <Box sx={{ mt: 1 }}>
                                <Typography sx={{ fontSize: 10.5, color: '#9a9ec4', mb: 0.75 }}>
                                  Click any column below to select it as <strong>Text Column</strong> (or click <strong>+ Pair</strong> for Positive Pair):
                                </Typography>
                                <Box sx={{ maxHeight: 190, overflow: 'auto', bgcolor: '#10101c', borderRadius: 1, border: '1px solid #252540' }}>
                                  <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
                                    <Box component="thead" sx={{ position: 'sticky', top: 0, bgcolor: '#1c1c30', zIndex: 1 }}>
                                      <Box component="tr">
                                        {schemaPreview.columns.map((col) => {
                                          const activeText = (config.text_column ?? 'text') === col.name;
                                          const activePair = config.positive_column === col.name;
                                          return (
                                            <Box
                                              component="th"
                                              key={col.name}
                                              onClick={() => setConfig({ ...config, text_column: col.name })}
                                              sx={{
                                                textAlign: 'left',
                                                px: 1.25,
                                                py: 0.75,
                                                borderBottom: '1px solid #2e2e4a',
                                                borderRight: '1px solid #222238',
                                                cursor: 'pointer',
                                                bgcolor: activeText ? 'rgba(124, 77, 255, 0.25)' : activePair ? 'rgba(20, 184, 166, 0.2)' : 'transparent',
                                                '&:hover': { bgcolor: activeText ? 'rgba(124, 77, 255, 0.35)' : 'rgba(255,255,255,0.06)' },
                                                whiteSpace: 'nowrap',
                                              }}
                                            >
                                              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                                                <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: activeText ? '#c4b5fd' : activePair ? '#5eead4' : '#e5e7eb' }}>
                                                  {col.name}
                                                </Typography>
                                                {activeText ? (
                                                  <Chip label="Text" size="small" sx={{ height: 17, fontSize: 10, bgcolor: '#7c4dff', color: '#fff' }} />
                                                ) : activePair ? (
                                                  <Chip label="Pair" size="small" sx={{ height: 17, fontSize: 10, bgcolor: '#0d9488', color: '#fff' }} />
                                                ) : (
                                                  <Chip
                                                    label="+ Pair"
                                                    size="small"
                                                    onClick={(e) => {
                                                      e.stopPropagation();
                                                      setConfig({ ...config, positive_column: col.name });
                                                    }}
                                                    sx={{ height: 17, fontSize: 10, bgcolor: '#262640', color: '#a5b4fc', '&:hover': { bgcolor: '#0d9488', color: '#fff' } }}
                                                  />
                                                )}
                                              </Box>
                                            </Box>
                                          );
                                        })}
                                      </Box>
                                    </Box>
                                    <Box component="tbody">
                                      {schemaPreview.rows.map((r, rIdx) => (
                                        <Box component="tr" key={rIdx} sx={{ '&:hover': { bgcolor: 'rgba(255,255,255,0.02)' } }}>
                                          {schemaPreview.columns.map((col) => {
                                            const activeText = (config.text_column ?? 'text') === col.name;
                                            const activePair = config.positive_column === col.name;
                                            const rawVal = r?.[col.name];
                                            const displayVal = rawVal === null || rawVal === undefined
                                              ? ''
                                              : typeof rawVal === 'object'
                                                ? JSON.stringify(rawVal)
                                                : String(rawVal);
                                            return (
                                              <Box
                                                component="td"
                                                key={col.name}
                                                onClick={() => setConfig({ ...config, text_column: col.name })}
                                                title={displayVal}
                                                sx={{
                                                  px: 1.25,
                                                  py: 0.65,
                                                  borderBottom: '1px solid #1e1e32',
                                                  borderRight: '1px solid #1e1e32',
                                                  color: activeText ? '#ede9fe' : '#cbd5e1',
                                                  bgcolor: activeText ? 'rgba(124, 77, 255, 0.10)' : activePair ? 'rgba(20, 184, 166, 0.08)' : 'transparent',
                                                  cursor: 'pointer',
                                                  maxWidth: 260,
                                                  overflow: 'hidden',
                                                  textOverflow: 'ellipsis',
                                                  whiteSpace: 'nowrap',
                                                }}
                                              >
                                                {displayVal}
                                              </Box>
                                            );
                                          })}
                                        </Box>
                                      ))}
                                    </Box>
                                  </Box>
                                </Box>
                              </Box>
                            )}
                          </Box>
                        ) : null}
                      </Box>
                    )}
                  </Box>
  );
}
